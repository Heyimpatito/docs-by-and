# Regenera public/fonts/*.ttf a partir de @fontsource (instalar temporalmente) con fontTools.
# Uso: npm i --no-save @fontsource/{arimo,tinos,carlito,caladea,cousine,courier-prime} && python3 scripts/make-fonts.py
from fontTools.ttLib import TTFont
import os
nm = 'node_modules/@fontsource/'
spec = {'arimo': ['400-normal', '700-normal', '400-italic', '700-italic'], 'tinos': ['400-normal', '700-normal', '400-italic', '700-italic'],
        'carlito': ['400-normal', '700-normal', '400-italic', '700-italic'], 'caladea': ['400-normal', '700-normal'],
        'cousine': ['400-normal', '700-normal'], 'courier-prime': ['400-normal', '700-normal'], 'caveat': ['600-normal']}
for fam, vs in spec.items():
    for v in vs:
        f = TTFont(f'{nm}{fam}/files/{fam}-latin-{v}.woff'); f.flavor = None; f.save(f'public/fonts/{fam}-{v}.ttf')
