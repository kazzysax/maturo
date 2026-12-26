# The pictures

Every 3D picture on the site is made from code in `scene.py`, with Blender's Python package. No stock images and no downloaded models.

```bash
python3 -m pip install bpy pillow
./render.sh          # writes art/out, a few minutes on a laptop
python3 export.py    # writes web/public/art
```

`paper.html` is the face of the card in the pictures, saved as `paper.png`.
