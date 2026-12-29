# A small writer for .xlsx workbooks, for templates/sheets/*.xlsx (spec.py). Only the standard library: the spec runs in CI
# without anything installed (G-18). It writes what those workbooks need: texts and numbers, a few styles, notes on cells,
# lists to choose from, column widths and formats, a frozen first row. The same input gives the same bytes on every machine:
# fixed times, and the parts are stored without compression (zlib differs between versions).
import zipfile
from xml.sax.saxutils import escape

NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
NEEDED, OPTIONAL, PANEL = "FFFFD966", "FFD9E2F3", "FFD9D9D9"
# name: (font, fill, number format, wrap, border)
STYLES = {"plain": (0, 0, 0, 0, 0), "needed": (1, 2, 0, 0, 0), "optional": (1, 3, 0, 0, 0), "panel": (1, 4, 0, 0, 0), "date": (0, 0, 164, 0, 0),
          "time": (0, 0, 165, 0, 0), "text": (0, 0, 49, 0, 0), "title": (2, 0, 0, 0, 0), "wrap": (0, 0, 0, 1, 0),
          # The Guide: a head row, cells of a table, a line over a part of the page.
          "section": (3, 0, 0, 0, 0), "head": (4, 5, 0, 1, 1), "number": (1, 0, 0, 1, 1), "cell": (0, 0, 0, 1, 1), "cellbold": (1, 0, 0, 1, 1), "celltext": (0, 0, 49, 1, 1), "group": (1, 6, 0, 1, 1),
          "cellneeded": (1, 2, 0, 1, 1), "celloptional": (1, 3, 0, 1, 1), "cellpanel": (1, 4, 0, 1, 1)}
STYLE_NO = {name: i for i, name in enumerate(STYLES)}


def letter(n):
    s = ""
    while n > 0:
        n, r = divmod(n - 1, 26); s = chr(65 + r) + s
    return s


def styles():
    fill = lambda c: f'<fill><patternFill patternType="solid"><fgColor rgb="{c}"/><bgColor indexed="64"/></patternFill></fill>'
    font = lambda size, bold, colour="FF000000": f'<font>{"<b/>" if bold else ""}<sz val="{size}"/><color rgb="{colour}"/><name val="Arial"/></font>'
    line = "".join(f'<{x} style="thin"><color rgb="FFBFBFBF"/></{x}>' for x in ("left", "right", "top", "bottom"))
    xf = "".join(f'<xf numFmtId="{n}" fontId="{f}" fillId="{b}" borderId="{e}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">'
                 f'<alignment{" horizontal=" + chr(34) + "center" + chr(34) if name == "number" else ""} vertical="{"center" if name in ("head", "title", "section") else "top"}"{" wrapText=" + chr(34) + "1" + chr(34) if w else ""}/></xf>' for name, (f, b, n, w, e) in STYLES.items())
    return (f'{HEAD}<styleSheet {NS}><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/><numFmt numFmtId="165" formatCode="yyyy\\-mm\\-dd\\ hh:mm"/></numFmts>'
            f'<fonts count="5">{font(10, 0)}{font(10, 1)}{font(18, 1)}{font(13, 1)}{font(10, 1, "FFFFFFFF")}</fonts>'
            f'<fills count="7"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>{fill(NEEDED)}{fill(OPTIONAL)}{fill(PANEL)}{fill("FF1F3864")}{fill("FFF2F2F2")}</fills>'
            f'<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>{line}<diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            f'<cellXfs count="{len(STYLES)}">{xf}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>')


def write(path, tabs):
    """tabs: [{name, rows: [[(value, style) or None]], widths: [n], formats: [style], notes: {column: text}, lists: {column: [value]}, freeze}]
    Columns from 1; notes stand on row 1. A page to read has page: True (no grid lines, one page wide), merges: [(row, first, last)] and
    heights: {row: points}, because no program works out the height of a merged cell."""
    strings, index = [], {}
    def shared(text):
        if text not in index:
            index[text] = len(strings); strings.append(text)
        return index[text]
    parts = {}
    for n, tab in enumerate(tabs, 1):
        rows = []
        for r, row in enumerate(tab["rows"], 1):
            cells = []
            for c, cell in enumerate(row, 1):
                if cell is None: continue
                value, style = cell
                at = f'<c r="{letter(c)}{r}" s="{STYLE_NO[style]}"'
                if value == "": cells.append(f"{at}/>"); continue
                cells.append(f"{at}><v>{value}</v></c>" if isinstance(value, (int, float)) else f'{at} t="s"><v>{shared(value)}</v></c>')
            high = tab.get("heights", {}).get(r)
            rows.append(f'<row r="{r}"{f" ht={chr(34)}{high}{chr(34)} customHeight={chr(34)}1{chr(34)}" if high else ""}>{"".join(cells)}</row>')
        cols = "".join(f'<col min="{i}" max="{i}" width="{w}" customWidth="1" style="{STYLE_NO[f]}"/>' for i, (w, f) in enumerate(zip(tab["widths"], tab["formats"]), 1))
        lists = "".join(f'<dataValidation type="list" allowBlank="1" showErrorMessage="0" sqref="{letter(c)}2:{letter(c)}1000"><formula1>"{escape(",".join(v))}"</formula1></dataValidation>'
                        for c, v in sorted(tab.get("lists", {}).items()))
        pane = '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' if tab.get("freeze") else ""
        grid = ' showGridLines="0"' if tab.get("page") else ""
        merges = "".join(f'<mergeCell ref="{letter(a)}{r}:{letter(b)}{r}"/>' for r, a, b in tab.get("merges", []))
        notes = sorted(tab.get("notes", {}).items())
        parts[f"xl/worksheets/sheet{n}.xml"] = (
            f'{HEAD}<worksheet {NS} xmlns:r="{REL}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView{grid} workbookViewId="0">{pane}</sheetView></sheetViews><cols>{cols}</cols>'
            f'<sheetData>{"".join(rows)}</sheetData>' + (f'<autoFilter ref="{tab["filter"]}"/>' if tab.get("filter") else "")
            + (f'<mergeCells count="{len(tab["merges"])}">{merges}</mergeCells>' if merges else "") + (f'<dataValidations count="{len(tab["lists"])}">{lists}</dataValidations>' if lists else "")
            + '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>'
            + ('<legacyDrawing r:id="rId1"/>' if notes else "") + "</worksheet>")
        if notes:
            parts[f"xl/worksheets/_rels/sheet{n}.xml.rels"] = (
                f'{HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{REL}/vmlDrawing" Target="../drawings/vmlDrawing{n}.vml"/>'
                f'<Relationship Id="rId2" Type="{REL}/comments" Target="../comments{n}.xml"/></Relationships>')
            parts[f"xl/comments{n}.xml"] = (f'{HEAD}<comments {NS}><authors><author>Kiganto OS</author></authors><commentList>'
                + "".join(f'<comment ref="{letter(c)}1" authorId="0"><text><r><t xml:space="preserve">{escape(t)}</t></r></text></comment>' for c, t in notes) + "</commentList></comments>")
            parts[f"xl/drawings/vmlDrawing{n}.vml"] = (
                '<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">'
                '<v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe"><v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>'
                + "".join(f'<v:shape id="_x0000_s{n * 1000 + c}" type="#_x0000_t202" style="position:absolute;margin-left:60pt;margin-top:2pt;width:260pt;height:150pt;z-index:{c};visibility:hidden" fillcolor="#ffffe1" o:insetmode="auto">'
                          f'<v:fill color2="#ffffe1"/><v:textbox/><x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/><x:Anchor>{c}, 15, 0, 2, {c + 3}, 15, 10, 4</x:Anchor><x:AutoFill>False</x:AutoFill><x:Row>0</x:Row><x:Column>{c - 1}</x:Column></x:ClientData></v:shape>'
                          for c, _ in notes) + "</xml>")
    many = range(1, len(tabs) + 1); noted = [n for n in many if tabs[n - 1].get("notes")]
    ct = "application/vnd.openxmlformats-officedocument.spreadsheetml."
    parts["xl/sharedStrings.xml"] = f'{HEAD}<sst {NS} uniqueCount="{len(strings)}">' + "".join(f'<si><t xml:space="preserve">{escape(s)}</t></si>' for s in strings) + "</sst>"
    parts["xl/styles.xml"] = styles()
    parts["xl/workbook.xml"] = f'{HEAD}<workbook {NS} xmlns:r="{REL}"><sheets>' + "".join(f'<sheet name="{escape(tabs[n - 1]["name"])}" sheetId="{n}" r:id="rId{n}"/>' for n in many) + "</sheets></workbook>"
    parts["xl/_rels/workbook.xml.rels"] = (f'{HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + "".join(f'<Relationship Id="rId{n}" Type="{REL}/worksheet" Target="worksheets/sheet{n}.xml"/>' for n in many)
        + f'<Relationship Id="rId{len(tabs) + 1}" Type="{REL}/styles" Target="styles.xml"/><Relationship Id="rId{len(tabs) + 2}" Type="{REL}/sharedStrings" Target="sharedStrings.xml"/></Relationships>')
    parts["_rels/.rels"] = f'{HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>'
    types = (f'{HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/><Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>'
        f'<Override PartName="/xl/workbook.xml" ContentType="{ct}sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="{ct}styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="{ct}sharedStrings+xml"/>'
        + "".join(f'<Override PartName="/xl/worksheets/sheet{n}.xml" ContentType="{ct}worksheet+xml"/>' for n in many)
        + "".join(f'<Override PartName="/xl/comments{n}.xml" ContentType="{ct}comments+xml"/>' for n in noted) + "</Types>")
    with zipfile.ZipFile(path, "w", zipfile.ZIP_STORED) as z:
        for name, text in [("[Content_Types].xml", types), *sorted(parts.items())]:
            info = zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0)); info.create_system = 3; info.external_attr = 0o644 << 16
            z.writestr(info, text.encode("utf8"))
