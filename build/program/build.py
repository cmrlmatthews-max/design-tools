"""Assemble ../../program/index.html from the shell and the parts in this folder.

Run: python3 build/program/build.py

The src modules are inlined as IIFE-wrapped blocks:
    const BarsMod = (() => { ...source without "export"...; return { names }; })();
Their one-line relative imports are rewritten to destructure from the other wrapped modules, and the modules are
placed in dependency order (each one after everything it imports). The //@@MODULES@@ marker in 01_config.js takes
the whole block; a //@@MODULE key@@ marker still places a single module (and fails if the module was placed twice).
"""
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.normpath(os.path.join(HERE, '..', '..', 'src'))
OUT = os.path.normpath(os.path.join(HERE, '..', '..', 'program', 'index.html'))

# key -> (global name, path under src). The order here does not matter: imports set the order.
MODS = {
    # shared
    'storage': ('StorageMod', 'shared/storage.js'),
    'screenshot': ('ShotMod', 'shared/screenshot.js'),
    'project': ('ProjectMod', 'shared/project.js'),
    # program stack modules
    'calc': ('CalcMod', 'program/calc.js'),
    'presets': ('PresetsMod', 'program/presets.js'),
    'csv': ('CsvMod', 'program/csv.js'),
    'derived': ('DerivedMod', 'program/derived.js'),
    'sun': ('SunMod', 'program/sun.js'),
    'study': ('StudyMod', 'program/study.js'),
}
BY_PATH = {rel: key for key, (_, rel) in MODS.items()}

EXPORT_RE = re.compile(r'^export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)', re.M)
# one-line imports: { a, b } from "./x.js" | "../shared/x.js" | "../tower/x.js"   (single or double quotes)
IMPORT_RE = re.compile(r'^import\s*\{([^}]*)\}\s*from\s*["\'](\.{1,2}/[\w./-]+)["\'];?[ \t]*$', re.M)


def rd(p):
    with open(p if os.path.isabs(p) else os.path.join(HERE, p), encoding='utf-8') as f:
        return f.read()


def source_of(key):
    name, rel = MODS[key]
    path = os.path.join(SRC, rel)
    if not os.path.isfile(path):
        raise SystemExit('missing module: src/' + rel)
    return rd(path)


def imports_of(key):
    """The module keys that `key` imports (resolved against the importing file's folder)."""
    _, rel = MODS[key]
    out = []
    for m in IMPORT_RE.finditer(source_of(key)):
        target = os.path.normpath(os.path.join(os.path.dirname(rel), m.group(2))).replace(os.sep, '/')
        if target not in BY_PATH:
            raise SystemExit(f'src/{rel}: import from {m.group(2)} (src/{target}), which is not registered in MODS')
        out.append(BY_PATH[target])
    return out


def wrap(key):
    name, rel = MODS[key]
    src = source_of(key)
    exports = EXPORT_RE.findall(src)
    if not exports:
        raise SystemExit('no exports found in src/' + rel)

    def imp(m):
        target = os.path.normpath(os.path.join(os.path.dirname(rel), m.group(2))).replace(os.sep, '/')
        return f'const {{{m.group(1)}}} = {MODS[BY_PATH[target]][0]};'

    src = IMPORT_RE.sub(imp, src)
    src = re.sub(r'^export\s+', '', src, flags=re.M)
    if re.search(r'^\s*import\s', src, re.M):
        raise SystemExit('unrewritten import left in src/' + rel + ' (only one-line `import { a, b } from "./x.js"` is supported)')
    if re.search(r'^\s*export\s*\{', src, re.M):
        raise SystemExit('`export { ... }` lists are not supported in src/' + rel)
    return f'const {name} = (() => {{\n{src}\nreturn {{ {", ".join(exports)} }};\n}})();\n'


placed = []


def ordered(keys):
    """Dependency order: every module after the modules it imports. Ties keep the order of `keys`."""
    out, seen, stack = [], set(), []

    def visit(k):
        if k in seen:
            return
        if k in stack:
            raise SystemExit('import cycle: ' + ' -> '.join(stack + [k]))
        stack.append(k)
        for dep in imports_of(k):
            visit(dep)
        stack.pop()
        seen.add(k)
        out.append(k)

    for k in keys:
        visit(k)
    return out


def emit(keys):
    block = []
    for k in ordered(keys):
        if k in placed:
            continue
        placed.append(k)
        block.append(f'/* ---- src/{MODS[k][1]} ---- */\n' + wrap(k))
    return '\n'.join(block)


def part(name):
    s = rd(name)
    if '//@@MODULES@@' in s:
        s = s.replace('//@@MODULES@@', emit(list(MODS)))
    for m in re.findall(r'//@@MODULE (\w+)@@', s):
        if m not in MODS:
            raise SystemExit('unknown module marker: ' + m)
        s = s.replace(f'//@@MODULE {m}@@', emit([m]))
    return s


# ---- head: shell (ends at </style>) + the extra CSS ------------------------------------------
shell = rd('shell.html')
i_end = shell.index('</style>')
head = shell[:i_end] + rd('css_add.css') + '</style>\n'
head += '</head>\n<body>\n'

# Part order. 01_config.js holds the //@@MODULES@@ block.
PARTS = [
    '00_imports.js',
    '01_config.js',
    '02_store.js',
    '03_render.js',
    '04_ui.js',
    '05_sheet.js',
    '06_storage.js',
    '07_project.js',
    '08_screenshot.js',
    '09_tests.js',
    '10_start.js',
]
missing = [p for p in PARTS if not os.path.isfile(os.path.join(HERE, p))]
if missing:
    raise SystemExit('missing parts: ' + ', '.join(missing))
js = '\n'.join(part(p) for p in PARTS)
unplaced = [k for k in MODS if k not in placed]
if unplaced:
    raise SystemExit('modules never placed: ' + ', '.join(unplaced))

html = head + rd('body.html') + '<script type="module">\n' + js + '</script>\n</body>\n</html>\n'
os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, 'w', encoding='utf-8') as f:
    f.write(html)
print('wrote', OUT, len(html), 'bytes', html.count('\n'), 'lines; modules:', ', '.join(placed))
