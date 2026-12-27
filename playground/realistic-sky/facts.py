# Recomputes every number in the video from the source data.
# pip download --no-deps pvlib colour-science, unzip both wheels into one folder, then: python3 -I facts.py <folder>
import re,csv,math,sys
X=sys.argv[1]
rows=[r for r in csv.reader(open(X+"/pvlib/data/ASTMG173.csv"))]
sun={}
for r in rows:
    try: sun[float(r[0])]=float(r[1])   # extraterrestrial
    except: pass
print(rows[0],rows[1])
L=open(X+"/colour/colorimetry/datasets/cmfs.py").read().split("\n")[1374:]
cmf={}
for l in L:
    m=re.match(r"\s+(\d{3}): \(([^)]*)\)",l)
    if m:
        k=int(m[1])
        if k in cmf: break
        cmf[k]=[float(v) for v in m[2].split(",")]
print(len(cmf),cmf[400],cmf[450],cmf[555])
kr=lambda z:1/(math.cos(math.radians(z))+0.50572*(6.07995+90-z)**-1.6364)
print("airmass 0,60,90:",kr(0),kr(60),kr(90))
print("scatter 400/700",(700/400)**4,"400/450",(450/400)**4, "400/470",(470/400)**4)
rayl=lambda l:(l)**-4
band=lambda f,a,b:sum(f(l) for l in range(a,b))/(b-a)
print("sun 380-425 vs 450-495 per nm",band(lambda l:sun[l],380,425)/band(lambda l:sun[l],450,495))
print("sky (sun*l^-4) violet vs blue",band(lambda l:sun[l]*rayl(l),380,425)/band(lambda l:sun[l]*rayl(l),450,495))
print("eye V(l) blue/violet",band(lambda l:cmf[l][1],450,495)/band(lambda l:cmf[l][1],380,425))
print("eye-weighted sum(xyz) blue/violet",band(lambda l:sum(cmf[l]),450,495)/band(lambda l:sum(cmf[l]),380,425))
# skylight chromaticity
def XYZ(f): return [sum(f(l)*cmf[l][i] for l in range(380,781)) for i in range(3)]
for n,f in [("sky single scatter",lambda l:sun[l]*rayl(l)),("sun",lambda l:sun[l])]:
    x=XYZ(f);s=sum(x);print(n,x[0]/s,x[1]/s)
    M=[[3.2406,-1.5372,-.4986],[-.9689,1.8758,.0415],[.0557,-.204,1.057]]
    rgb=[sum(M[i][j]*x[j] for j in range(3)) for i in range(3)];m=max(rgb);print([round(v/m,3) for v in rgb])
