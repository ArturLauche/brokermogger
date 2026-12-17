# Postal PDF typeface

Geist-Print.ttf is a static, 400-weight copy of the bundled Geist-Variable.woff2
under the same SIL Open Font License (LICENSE.txt). PDFKit embeds a subset
in each letter. The static face avoids variable WOFF2 subsetting errors and
does not contact a font service. Recreate it from the repository root with
fontTools and Brotli installed:

```python
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

face = TTFont("app/fonts/Geist-Variable.woff2", recalcTimestamp=False)
instance = instantiateVariableFont(face, {axis.axisTag: axis.defaultValue for axis in face["fvar"].axes})
instance.flavor = None
instance.save("app/fonts/Geist-Print.ttf")
```

If any character is missing, use the approved UTF-8 text instead of silently
dropping or transliterating names or addresses.
