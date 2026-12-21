# Foto de perfil de Instagram: el aro del logo con colores vivos (degradado en OKLCH, sin pasar por gris).
# Uso: python3 scripts/make-ig-logo.py  →  docs/instagram/foto-perfil-B.png y foto-perfil-C.png
import numpy as np
from PIL import Image
def srgb2lin(c):
    c = c/255; return np.where(c<=0.04045, c/12.92, ((c+0.055)/1.055)**2.4)
def lin2srgb(c):
    c = np.clip(c,0,1); return np.where(c<=0.0031308, c*12.92, 1.055*c**(1/2.4)-0.055)*255
def rgb2oklab(rgb):
    l,m,s = (np.array([[0.4122214708,0.5363325363,0.0514459929],[0.2119034982,0.6806995451,0.1073969566],[0.0883024619,0.2817188376,0.6299787005]]) @ srgb2lin(np.array(rgb,float)))
    l,m,s = np.cbrt([l,m,s])
    return np.array([0.2104542553*l+0.7936177850*m-0.0040720468*s, 1.9779984951*l-2.4285922050*m+0.4505937099*s, 0.0259040371*l+0.7827717662*m-0.8086757660*s])
def oklab2rgb(L,a,b):
    l=(L+0.3963377774*a+0.2158037573*b)**3; m=(L-0.1055613458*a-0.0638541728*b)**3; s=(L-0.0894841775*a-1.2914855480*b)**3
    r=4.0767416621*l-3.3077115913*m+0.2309699292*s; g=-1.2684380046*l+2.6097574011*m-0.3413193965*s; bb=-0.0041960863*l-0.7034186147*m+1.7076147010*s
    return lin2srgb(np.stack([r,g,bb],-1))
def lch(rgb):
    L,a,b = rgb2oklab(rgb); return np.array([L, np.hypot(a,b), np.degrees(np.arctan2(b,a))%360])

M1=np.array([[4.0767416621,-3.3077115913,0.2309699292],[-1.2684380046,2.6097574011,-0.3413193965],[-0.0041960863,-0.7034186147,1.7076147010]])
def lab2lin(L,a,b):
    l=(L+0.3963377774*a+0.2158037573*b)**3; m=(L-0.1055613458*a-0.0638541728*b)**3; s=(L-0.0894841775*a-1.2914855480*b)**3
    return np.stack([l,m,s],-1)@M1.T
def ing(L,C,H): v=lab2lin(L,C*np.cos(H),C*np.sin(H)); return np.all((v>=0)&(v<=1),-1)
def gamut(L,C,H):
    lo=np.zeros_like(C); hi=C.copy(); full=ing(L,C,H)
    for _ in range(20):
        mid=(lo+hi)/2; g=ing(L,mid,H); lo=np.where(g,mid,lo); hi=np.where(g,hi,mid)
    C=np.where(full,C,lo); return lab2lin(L,C*np.cos(H),C*np.sin(H))
def lut(stops,boost,n=4096,sigma=0.018):
    S=np.array([lch(s) for s in stops]); S[:,1]*=boost
    h=[np.radians(S[0,2])]
    for k in range(1,len(S)):
        dh=(np.radians(S[k,2])-h[-1]+np.pi)%(2*np.pi)-np.pi; h.append(h[-1]+dh)
    m=len(S); P=np.c_[S[:,0],S[:,1],h]; turn=np.array([0,0,h[-1]-h[0]]) if False else None
    # periodicidad: tono del punto j+m = tono del punto j + vuelta completa
    full=np.round((h[-1]-h[0])/(2*np.pi))*2*np.pi if abs(h[-1]-h[0])>1 else 0
    # tras el último stop (= primero + vuelta), seguimos con el segundo + vuelta
    def get(j):
        q=j//(m-1); r=j%(m-1); p=P[r].copy(); p[2]+=q*full; return p
    t=np.arange(n)/n*(m-1); i=np.floor(t).astype(int); u=(t-i)[:,None]
    p0=np.array([get(j-1) for j in i]);p1=np.array([get(j) for j in i]);p2=np.array([get(j+1) for j in i]);p3=np.array([get(j+2) for j in i])
    c=0.5*((2*p1)+(-p0+p2)*u+(2*p0-5*p1+4*p2-p3)*u**2+(-p0+3*p1-3*p2+p3)*u**3)
    rgb=gamut(c[:,0],np.maximum(c[:,1],0),c[:,2])
    # suavizado circular (quita los quiebres del borde de gama)
    k=np.arange(n); k=np.minimum(k,n-k); g=np.exp(-0.5*(k/(sigma*n))**2); g/=g.sum()
    rgb=np.real(np.fft.ifft(np.fft.fft(rgb,axis=0)*np.fft.fft(g)[:,None],axis=0))
    return rgb
def render(size,r,stops,hole,boost=1.0,ss=3):
    L=lut(stops,boost); n=len(L)
    N=size*ss; y,x=np.mgrid[0:N,0:N]; x=(x+0.5)/N-0.5; y=(y+0.5)/N-0.5
    d=np.hypot(x,y); f=((np.arctan2(x,-y)/(2*np.pi)+1)%1)
    col=L[(f*n).astype(int)%n]
    ring=((d<=r)&(d>=r*hole))[...,None]
    lin=np.where(ring,col,0).reshape(size,ss,size,ss,3).mean((1,3))  # promedio en luz lineal
    return Image.fromarray(lin2srgb(lin).astype(np.uint8))
ORIG=[(0x2f,0xe2,0xc4),(0xa6,0xe9,0x8f),(0xf6,0xa4,0x7c),(0xd1,0x4b,0x8f),(0x2f,0xe2,0xc4)]
VIVO=[(0x00,0xf0,0xc8),(0x9c,0xf5,0x4a),(0xff,0xb8,0x30),(0xff,0x3d,0x7f),(0x9b,0x4d,0xff),(0x00,0xf0,0xc8)]
b=render(1080,0.38,ORIG,6.5/12,boost=1.35); c=render(1080,0.40,VIVO,0.5)
b.save('docs/instagram/foto-perfil-B.png'); c.save('docs/instagram/foto-perfil-C.png')
