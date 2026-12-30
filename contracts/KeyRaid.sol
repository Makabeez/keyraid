// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @title KeyRaid
/// @notice Community war on X Layer. Every vault is locked by a real but deliberately tiny
///         elliptic-curve key on y^2 = x^3 + 7 (Ethereum's own equation). Nobody knows the private
///         key: it is derived on chain by hashing to the curve. Crack it and you can sign as the vault.
///         Players are ML-DSA-65 keys, checked by X Layer's native post-quantum precompile.
/// @dev Holds no funds and no tokens. Points have no monetary value.
contract KeyRaid {
    address internal constant ML_DSA_65 = 0x786C617965720000000000000000000000000100;
    uint256 internal constant PK_LEN = 1952;
    uint256 internal constant SIG_LEN = 3309;

    uint256 public constant LEVELS = 8;
    uint256 public constant START_LEVEL = 3;
    uint256 public constant MAX_VAULTS = 32;
    uint256 public constant POT_CAP = 6 hours; // pot earns 1 point per second, up to this
    uint256 public constant MIN_POT = 30;
    uint256 public constant SHIELD_TIME = 10 minutes;

    bytes32 internal constant RAID = keccak256("KeyRaid.raid.v1");
    bytes32 internal constant SHIELD = keccak256("KeyRaid.shield.v1");

    struct Vault {
        address token; // the community's token, shown in the UI only
        uint64 lockId; // increases on every new lock, so every signature is single use
        uint8 level;
        uint8 votes; // defenders who signed for the current lock
        uint64 qx; // public key of the current lock
        uint64 qy;
        uint40 accrueFrom; // pot starts here; in the future while the shield is up
        uint128 score;
        uint32 raidsWon;
        uint32 raidsLost;
        uint32 shields;
        uint32 members;
    }

    struct Player {
        uint8 home; // vault index + 1, fixed at the first action
        uint32 lastDay;
        uint32 streak;
        uint32 raids;
        uint32 defenses;
        uint128 stolen;
    }

    address public immutable owner;
    uint8 public immutable shieldVotes;

    Vault[] internal _vaults;
    string[] internal _names;
    mapping(bytes32 player => Player) public players;
    mapping(bytes32 player => mapping(uint256 vault => uint64 lockId)) public votedLock;
    uint256 public playerCount;
    uint256 public pqActions;

    event VaultAdded(uint256 indexed vault, string name, address token);
    event Joined(bytes32 indexed player, uint256 indexed vault);
    event NewLock(uint256 indexed vault, uint64 lockId, uint8 level, uint64 qx, uint64 qy);
    event Defended(uint256 indexed vault, bytes32 indexed player, uint64 lockId, uint8 votes);
    event ShieldUp(uint256 indexed vault, uint256 banked, uint256 until);
    event Cracked(uint256 indexed vault, uint256 indexed byVault, bytes32 indexed player, uint64 lockId, uint8 level, uint256 stolen);

    error NotOwner();
    error BadVault();
    error StaleLock();
    error Shielded();
    error PotTooSmall();
    error OwnVault();
    error WrongHome();
    error AlreadyVoted();
    error BadKeyLength();
    error BadPostQuantumSignature();
    error BadVaultSignature();

    constructor(uint8 shieldVotes_) {
        require(shieldVotes_ > 0);
        owner = msg.sender;
        shieldVotes = shieldVotes_;
    }

    // ------------------------------------------------------------------ admin (the only power)

    function addVault(string calldata name, address token) external {
        if (msg.sender != owner) revert NotOwner();
        uint256 id = _vaults.length;
        require(id < MAX_VAULTS && bytes(name).length > 0 && bytes(name).length <= 24);
        _vaults.push();
        _names.push(name);
        Vault storage v = _vaults[id];
        v.token = token;
        v.accrueFrom = uint40(block.timestamp);
        emit VaultAdded(id, name, token);
        _newLock(id, v, START_LEVEL);
    }

    // ------------------------------------------------------------------ play

    /// @notice Sign for your own vault. The last signature needed banks the pot and raises the shield.
    /// @dev Anyone may submit a player's signed action, so players need neither gas nor a wallet.
    function defend(uint256 vault, uint64 lockId, bytes calldata pk, bytes calldata sig) external {
        Vault storage v = _open(vault, lockId);
        bytes32 id = _auth(pk, sig, defendDigest(vault, lockId));
        if (votedLock[id][vault] == lockId) revert AlreadyVoted();
        votedLock[id][vault] = lockId;
        Player storage pl = _touch(id, vault);
        pl.defenses++;
        uint8 votes = ++v.votes;
        emit Defended(vault, id, lockId, votes);
        if (votes >= shieldVotes) {
            uint256 pot = potOf(vault);
            if (pot < MIN_POT) revert PotTooSmall();
            v.score += uint128(pot);
            v.shields++;
            v.accrueFrom = uint40(block.timestamp + SHIELD_TIME);
            emit ShieldUp(vault, pot, v.accrueFrom);
            _newLock(vault, v, v.level > 0 ? v.level - 1 : 0);
        }
    }

    /// @notice Take a vault's pot by signing with its cracked key.
    /// @param r  Schnorr commitment packed as x | y << 64
    /// @param s  Schnorr response
    /// @dev The Schnorr challenge commits to the raider, so a copied transaction cannot steal the raid.
    function raid(uint256 vault, uint64 lockId, uint256 home, uint128 r, uint64 s, bytes calldata pk, bytes calldata sig)
        external
    {
        Vault storage v = _open(vault, lockId);
        if (home >= _vaults.length) revert BadVault();
        if (home == vault) revert OwnVault();
        uint256 pot = potOf(vault);
        if (pot < MIN_POT) revert PotTooSmall();
        bytes32 id = _auth(pk, sig, raidDigest(vault, lockId, home, r, s));
        if (!_schnorr(v, vault, id, r, s)) revert BadVaultSignature();
        Player storage pl = _touch(id, home);
        pl.raids++;
        pl.stolen += uint128(pot);
        _vaults[home].score += uint128(pot);
        _vaults[home].raidsWon++;
        v.raidsLost++;
        v.accrueFrom = uint40(block.timestamp);
        uint8 level = v.level;
        emit Cracked(vault, home, id, lockId, level, pot);
        _newLock(vault, v, level + 1 < LEVELS ? level + 1 : level);
    }

    // ------------------------------------------------------------------ views

    function potOf(uint256 vault) public view returns (uint256) {
        uint256 from = _vaults[vault].accrueFrom;
        if (block.timestamp <= from) return 0;
        uint256 t = block.timestamp - from;
        return t > POT_CAP ? POT_CAP : t;
    }

    function vaultCount() external view returns (uint256) {
        return _vaults.length;
    }

    /// @notice Whole game state in one call.
    function board() external view returns (Vault[] memory vaults, string[] memory names, uint256 time) {
        return (_vaults, _names, block.timestamp);
    }

    function playerId(bytes calldata pk) external pure returns (bytes32) {
        return keccak256(pk);
    }

    function defendDigest(uint256 vault, uint64 lockId) public view returns (bytes32) {
        return keccak256(abi.encode(SHIELD, block.chainid, address(this), vault, lockId));
    }

    function raidDigest(uint256 vault, uint64 lockId, uint256 home, uint128 r, uint64 s) public view returns (bytes32) {
        return keccak256(abi.encode(RAID, block.chainid, address(this), vault, lockId, home, r, s));
    }

    /// @notice Challenge the raider must answer with the vault's private key.
    function challenge(uint256 vault, uint64 lockId, bytes32 player, uint128 r) public view returns (uint256) {
        return uint256(keccak256(abi.encode(block.chainid, address(this), vault, lockId, player, r)));
    }

    /// @notice Curve y^2 = x^3 + 7 mod p, prime order n, generator (gx, gy).
    function curve(uint256 level) public pure returns (uint256 p, uint256 n, uint256 gx, uint256 gy) {
        if (level == 0) return (258841498465939, 258841491555949, 3, 100996562857132); // 48 bits
        if (level == 1) return (992928777234739, 992928739629649, 4, 108568979229495); // 50 bits
        if (level == 2) return (4185496855006147, 4185496763266879, 2, 653384213968410); // 52 bits
        if (level == 3) return (13531956795841663, 13531956567745549, 1, 4906771000001065); // 54 bits
        if (level == 4) return (65809601867682103, 65809601938783501, 1, 23303665038381263); // 56 bits
        if (level == 5) return (287796513871039219, 287796514210926871, 3, 67415044325935282); // 58 bits
        if (level == 6) return (1019536897857751879, 1019536899832758751, 1, 497605026567886610); // 60 bits
        if (level == 7) return (4315714690202899351, 4315714686456964801, 1, 337861975224300049); // 62 bits
        revert BadVault();
    }

    // ------------------------------------------------------------------ internals

    function _open(uint256 vault, uint64 lockId) internal view returns (Vault storage v) {
        if (vault >= _vaults.length) revert BadVault();
        v = _vaults[vault];
        if (v.lockId != lockId) revert StaleLock();
        if (block.timestamp < v.accrueFrom) revert Shielded();
    }

    function _touch(bytes32 id, uint256 vault) internal returns (Player storage pl) {
        pl = players[id];
        if (pl.home == 0) {
            pl.home = uint8(vault + 1);
            _vaults[vault].members++;
            playerCount++;
            emit Joined(id, vault);
        } else if (pl.home != vault + 1) {
            revert WrongHome();
        }
        uint32 day = uint32(block.timestamp / 1 days);
        if (pl.lastDay != day) {
            pl.streak = pl.lastDay + 1 == day ? pl.streak + 1 : 1;
            pl.lastDay = day;
        }
        pqActions++;
    }

    /// @dev Precompile input is pk || sig || msg. It returns the word 1 when valid. A chain without the
    ///      precompile returns empty data, which must be treated as failure.
    function _auth(bytes calldata pk, bytes calldata sig, bytes32 digest) internal view returns (bytes32) {
        if (pk.length != PK_LEN || sig.length != SIG_LEN) revert BadKeyLength();
        (bool ok, bytes memory out) = ML_DSA_65.staticcall(abi.encodePacked(pk, sig, digest));
        if (!ok || out.length != 32 || abi.decode(out, (uint256)) != 1) revert BadPostQuantumSignature();
        return keccak256(pk);
    }

    /// @dev Hash to curve by try-and-increment. The group has prime order, so any point is a valid
    ///      public key, and nobody (this contract's author included) learns its private key.
    function _newLock(uint256 id, Vault storage v, uint256 level) internal {
        (uint256 p,,,) = curve(level);
        bytes32 seed = keccak256(abi.encode(blockhash(block.number - 1), block.prevrandao, block.timestamp, id, v.lockId));
        uint256 x;
        uint256 y;
        for (uint256 i;; ++i) {
            x = uint256(keccak256(abi.encode(seed, i))) % p;
            uint256 rhs = addmod(mulmod(mulmod(x, x, p), x, p), 7, p);
            y = _pow(rhs, (p + 1) / 4, p); // p = 3 mod 4
            if (y != 0 && mulmod(y, y, p) == rhs) break;
        }
        v.lockId++;
        v.level = uint8(level);
        v.votes = 0;
        v.qx = uint64(x);
        v.qy = uint64(y);
        emit NewLock(id, v.lockId, uint8(level), uint64(x), uint64(y));
    }

    function _pow(uint256 b, uint256 e, uint256 m) internal pure returns (uint256 r) {
        r = 1;
        while (e != 0) {
            if (e & 1 == 1) r = mulmod(r, b, m);
            b = mulmod(b, b, m);
            e >>= 1;
        }
    }

    /// @dev Checks s*G + (n - e)*Q == R.
    function _schnorr(Vault storage v, uint256 vault, bytes32 player, uint128 r, uint64 s) internal view returns (bool) {
        (uint256 p, uint256 n, uint256 gx, uint256 gy) = curve(v.level);
        uint256 rx = uint64(r);
        uint256 ry = r >> 64;
        if (rx >= p || ry >= p || s >= n) return false;
        if (mulmod(ry, ry, p) != addmod(mulmod(mulmod(rx, rx, p), rx, p), 7, p)) return false;
        uint256 e = n - (challenge(vault, v.lockId, player, r) % n); // in 1..n
        uint256 qx = v.qx;
        uint256 qy = v.qy;
        uint256 X;
        uint256 Y = 1;
        uint256 Z; // Z == 0 is infinity
        for (uint256 i = 63; i != 0;) {
            unchecked { --i; }
            (X, Y, Z) = _double(X, Y, Z, p);
            if ((s >> i) & 1 == 1) (X, Y, Z) = _addAffine(X, Y, Z, gx, gy, p);
            if ((e >> i) & 1 == 1) (X, Y, Z) = _addAffine(X, Y, Z, qx, qy, p);
        }
        if (Z == 0) return false;
        uint256 zz = mulmod(Z, Z, p);
        return mulmod(rx, zz, p) == X && mulmod(ry, mulmod(zz, Z, p), p) == Y;
    }

    // Field elements are below 2^62, so small sums and products of two never overflow.
    function _double(uint256 X, uint256 Y, uint256 Z, uint256 p) internal pure returns (uint256, uint256, uint256) {
        unchecked {
            if (Z == 0) return (0, 1, 0);
            uint256 a = (X * X) % p;
            uint256 b = (Y * Y) % p;
            uint256 c = (b * b) % p;
            uint256 d = (4 * X * b) % p;
            uint256 e = 3 * a;
            uint256 x3 = (e * e + 2 * (p - d)) % p;
            uint256 y3 = (e * (d + p - x3) + 8 * (p - c)) % p;
            return (x3, y3, (2 * Y * Z) % p);
        }
    }

    function _addAffine(uint256 X, uint256 Y, uint256 Z, uint256 x, uint256 y, uint256 p)
        internal
        pure
        returns (uint256, uint256, uint256)
    {
        unchecked {
            if (Z == 0) return (x, y, 1);
            uint256 zz = (Z * Z) % p;
            uint256 h = ((x * zz) % p + p - X) % p;
            uint256 t = (((y * zz) % p) * Z + p - Y) % p;
            if (h == 0) {
                if (t == 0) return _double(X, Y, Z, p);
                return (0, 1, 0);
            }
            uint256 hh = (h * h) % p;
            uint256 hhh = (hh * h) % p;
            uint256 u = (X * hh) % p;
            uint256 x3 = (t * t + (p - hhh) + 2 * (p - u)) % p;
            uint256 y3 = (t * (u + p - x3) + (p - Y) * hhh) % p;
            return (x3, y3, (Z * h) % p);
        }
    }
}
