import math,os,subprocess,sys
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
D='https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
I='https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg'
def tile(u,z,x,y,e):
    p=f't/{e}{z}_{x}_{y}'
    if not os.path.exists(p): subprocess.run(['curl','-sf','-m','25','--retry','2','-o',p,u.format(z=z,x=x,y=y)],check=True)
    return Image.open(p).convert('RGB')
def grid(u,z,la,lo,n,e):
    N=2**z; fx=(lo+180)/360*N; fy=(1-math.asinh(math.tan(math.radians(la)))/math.pi)/2*N
    # window of n tiles centred on the point, cut to the exact pixel
    x0=fx-n/2; y0=fy-n/2; X=range(int(x0),int(x0+n)+1); Y=range(int(y0),int(y0+n)+1)
    with ThreadPoolExecutor(8) as ex: r=list(ex.map(lambda a:(a,tile(u,z,a[0],a[1],e)),[(x,y) for x in X for y in Y]))
    o=Image.new('RGB',(256*len(X),256*len(Y)))
    for (x,y),im in r: o.paste(im,((x-X[0])*256,(y-Y[0])*256))
    a=round((x0-X[0])*256); b=round((y0-Y[0])*256); return o.crop((a,b,a+256*n,b+256*n))
out=sys.argv[1]
for n,la,lo in [('everest',27.988,86.925),('canyon',36.1,-112.1)]:
    grid(D,12,la,lo,4,'d').save(f'{out}/{n}_h.png'); grid(I,14,la,lo,16,'i').save(f'{out}/{n}.jpg',quality=92)
    print(n,'km across',40075.017*math.cos(math.radians(la))/4096*4)
