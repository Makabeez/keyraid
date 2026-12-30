// Pollard rho (r-adding walk, distinguished points, batched inversion) for y^2=x^3+7, p < 2^62.
typedef unsigned long long u64; typedef unsigned int u32;
#define X __attribute__((visibility("default")))
#define W 512
#define R 32
static u64 p,pinv,r2,one,n;
static inline void mul128(u64 a,u64 b,u64*hi,u64*lo){
  u64 a0=(u32)a,a1=a>>32,b0=(u32)b,b1=b>>32;
  u64 t=a0*b0,m=a1*b0+(t>>32),m2=a0*b1+(u32)m;
  *lo=a*b;*hi=a1*b1+(m>>32)+(m2>>32);
}
static inline u64 mm(u64 a,u64 b){u64 h,l,h2,l2;mul128(a,b,&h,&l);u64 q=l*pinv;mul128(q,p,&h2,&l2);
  u64 r=h+h2+(l!=0);return r>=p?r-p:r;}
static inline u64 ad(u64 a,u64 b){u64 r=a+b;return r>=p?r-p:r;}
static inline u64 sb(u64 a,u64 b){return a>=b?a-b:a+p-b;}
static inline u64 an(u64 a,u64 b){u64 r=a+b;return r>=n?r-n:r;}
static u64 toM(u64 a){return mm(a%p,r2);} static u64 frM(u64 a){return mm(a,1);}
static u64 inv(u64 a){u64 e=p-2,r=one;while(e){if(e&1)r=mm(r,a);a=mm(a,a);e>>=1;}return r;}
typedef struct{u64 x,y;int inf;}P;
static P addp(P a,P b){if(a.inf)return b;if(b.inf)return a;u64 l;
  if(a.x==b.x){if(a.y!=b.y||!a.y){P o={0,0,1};return o;}u64 s=mm(a.x,a.x);l=mm(ad(ad(s,s),s),inv(ad(a.y,a.y)));}
  else l=mm(sb(b.y,a.y),inv(sb(b.x,a.x)));
  P r;r.x=sb(sb(mm(l,l),a.x),b.x);r.y=sb(mm(l,sb(a.x,r.x)),a.y);r.inf=0;return r;}
static P mulp(u64 k,P a){P r={0,0,1};while(k){if(k&1)r=addp(r,a);a=addp(a,a);k>>=1;}return r;}
static u64 rs; static u64 rnd(void){rs+=0x9E3779B97F4A7C15ull;u64 z=rs;z=(z^(z>>30))*0xBF58476D1CE4E5B9ull;z=(z^(z>>27))*0x94D049BB133111EBull;return z^(z>>31);}
static P G,Q; static P st[R]; static u64 su[R],sv[R];
static u64 wx[W],wy[W],wa[W],wb[W],pre[W],dd[W]; static u64 dpm;
X u64 out[3*4096]; X u64* outp(void){return out;}
static void fresh(int i){for(;;){u64 a=rnd()%n,b=rnd()%n;P t=addp(mulp(a,G),mulp(b,Q));if(t.inf)continue;wx[i]=t.x;wy[i]=t.y;wa[i]=a;wb[i]=b;return;}}
// tableSeed must match across workers; walkSeed must differ.
X void init(u64 p_,u64 n_,u64 gx,u64 gy,u64 qx,u64 qy,u64 tableSeed,u64 walkSeed,int dpbits){
  p=p_;n=n_;u64 x=1;for(int i=0;i<6;i++)x*=2-p*x;pinv=0-x;
  u64 t=1;for(int i=0;i<64;i++)t=ad(t,t);one=t;for(int i=0;i<64;i++)t=ad(t,t);r2=t;
  G.x=toM(gx);G.y=toM(gy);G.inf=0;Q.x=toM(qx);Q.y=toM(qy);Q.inf=0;dpm=(1ull<<dpbits)-1;
  rs=tableSeed;for(int i=0;i<R;i++){do{su[i]=rnd()%n;sv[i]=rnd()%n;st[i]=addp(mulp(su[i],G),mulp(sv[i],Q));}while(st[i].inf);}
  rs=walkSeed;for(int i=0;i<W;i++)fresh(i);}
// Runs `iters` rounds of W steps; returns number of distinguished points in out[] as (x,a,b).
X int run(int iters){int c=0;for(int it=0;it<iters;it++){u64 acc=one;
  for(int i=0;i<W;i++){int j=wx[i]&(R-1);u64 d=sb(st[j].x,wx[i]);if(!d){fresh(i);j=wx[i]&(R-1);d=sb(st[j].x,wx[i]);if(!d)d=one;}dd[i]=d;pre[i]=acc;acc=mm(acc,d);}
  acc=inv(acc);
  for(int i=W-1;i>=0;i--){u64 iv=mm(acc,pre[i]);acc=mm(acc,dd[i]);int j=wx[i]&(R-1);
    u64 l=mm(sb(st[j].y,wy[i]),iv),x=sb(sb(mm(l,l),wx[i]),st[j].x);wy[i]=sb(mm(l,sb(wx[i],x)),wy[i]);wx[i]=x;
    wa[i]=an(wa[i],su[j]);wb[i]=an(wb[i],sv[j]);
    if(!((x>>5)&dpm)&&c<4096){out[3*c]=x;out[3*c+1]=wa[i];out[3*c+2]=wb[i];c++;fresh(i);}}
  }return c;}
