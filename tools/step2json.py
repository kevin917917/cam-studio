"""STEP -> JSON for CAM Studio.
Uses OCP (pythonocc) to read the B-rep, tessellate it and dump:
  - AABB, volume, area
  - triangle mesh (for Three.js)
  - planar face summary (for the feature tree)
Run:  python tools/step2json.py <in.STEP> <out.json>
"""
import json
import os
import sys

from OCP.BRep import BRep_Tool
from OCP.BRepAdaptor import BRepAdaptor_Surface
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepGProp import BRepGProp
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.Bnd import Bnd_Box
from OCP.GeomAbs import GeomAbs_Cylinder, GeomAbs_Plane
from OCP.GProp import GProp_GProps
from OCP.IFSelect import IFSelect_RetDone
from OCP.STEPControl import STEPControl_Reader
from OCP.TopAbs import TopAbs_FACE, TopAbs_REVERSED
from OCP.TopExp import TopExp_Explorer
from OCP.TopLoc import TopLoc_Location
from OCP.TopoDS import TopoDS


def main(src, dst):
    r = STEPControl_Reader()
    if r.ReadFile(src) != IFSelect_RetDone:
        raise SystemExit("STEP read failed: " + src)
    r.TransferRoots()
    shape = r.OneShape()

    box = Bnd_Box()
    BRepBndLib.AddOptimal_s(shape, box, False, False)
    xmin, ymin, zmin, xmax, ymax, zmax = box.Get()

    gp = GProp_GProps()
    BRepGProp.VolumeProperties_s(shape, gp)
    volume = gp.Mass()

    # tessellate
    BRepMesh_IncrementalMesh(shape, 0.08, False, 0.35, True)

    pos, idx = [], []
    planes, cyls = [], []
    vmap = {}          # 位置去重：让相邻面共用顶点，切片才能按边串环
    def vid(pt):
        k = (round(pt.X(), 4), round(pt.Y(), 4), round(pt.Z(), 4))
        i = vmap.get(k)
        if i is None:
            i = len(pos) // 3
            vmap[k] = i
            pos.extend([k[0], k[1], k[2]])
        return i

    e = TopExp_Explorer(shape, TopAbs_FACE)
    while e.More():
        f = TopoDS.Face_s(e.Current())
        ad = BRepAdaptor_Surface(f)
        p = GProp_GProps()
        BRepGProp.SurfaceProperties_s(f, p)
        area = p.Mass()
        t = ad.GetType()
        if t == GeomAbs_Plane:
            d = ad.Plane().Axis().Direction()
            planes.append({"area": round(area, 2), "z": round(ad.Plane().Location().Z(), 3),
                           "n": [round(d.X(), 4), round(d.Y(), 4), round(d.Z(), 4)]})
        elif t == GeomAbs_Cylinder:
            c = ad.Cylinder()
            cyls.append({"r": round(c.Radius(), 3), "area": round(area, 2)})

        try:
            loc = TopLoc_Location()
            tri = BRep_Tool.Triangulation_s(f, loc)
        except Exception:
            tri = None
        if tri is not None:
            trsf = loc.Transformation()
            ids = [vid(tri.Node(i).Transformed(trsf)) for i in range(1, tri.NbNodes() + 1)]
            rev = f.Orientation() == TopAbs_REVERSED
            for i in range(1, tri.NbTriangles() + 1):
                a, b, c = tri.Triangle(i).Get()
                a, b, c = ids[a - 1], ids[b - 1], ids[c - 1]
                if rev:
                    a, c = c, a
                if a == b or b == c or a == c:
                    continue
                idx.extend([a, b, c])
        e.Next()

    out = {
        "name": os.path.splitext(os.path.basename(src))[0],
        "aabb": {"min": [round(xmin, 3), round(ymin, 3), round(zmin, 3)],
                 "max": [round(xmax, 3), round(ymax, 3), round(zmax, 3)]},
        "volume": round(volume, 1),
        "stats": {"faces": len(planes) + len(cyls), "planes": len(planes), "cylinders": len(cyls),
                  "triangles": len(idx) // 3},
        "mesh": {"pos": pos, "idx": idx},
        "planesTop": sorted([p for p in planes if p["n"][2] > 0.9], key=lambda t: -t["area"])[:6],
        "cylRadii": sorted({c["r"] for c in cyls}),
    }
    os.makedirs(os.path.dirname(dst) or ".", exist_ok=True)
    with open(dst, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False)
    print("ok", dst, "tris=%d bytes=%d" % (len(idx) // 3, os.path.getsize(dst)))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
