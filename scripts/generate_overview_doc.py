from pathlib import Path
from PIL import Image
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "docs" / "assets"
OUT = ROOT / "docs" / "CodeSage_AI_Project_Overview.docx"
PURPLE = "7655E8"
INK = "172033"
MUTED = "5F6B7C"
PALE = "F3F1FC"
LINE = "E2E6ED"

hero_path = ASSETS / "codesage-landing.png"
hero = Image.open(hero_path).convert("RGB")
# Keep the actual landing page title and illustration; exclude unverified
# trust/security/count badges shown lower in the hero mockup.
hero.crop((100, 70, 1330, 445)).save(ASSETS / "codesage-landing-hero.png", quality=94)

doc = Document()
sec = doc.sections[0]
sec.top_margin, sec.bottom_margin = Inches(.62), Inches(.62)
sec.left_margin, sec.right_margin = Inches(.75), Inches(.75)
sec.header_distance, sec.footer_distance = Inches(.3), Inches(.3)

styles = doc.styles
normal = styles["Normal"]
normal.font.name = "Aptos"
normal.font.size = Pt(10)
normal.font.color.rgb = RGBColor.from_string(INK)
normal.paragraph_format.space_after = Pt(5)
normal.paragraph_format.line_spacing = 1.08
for name, size, color in [("Title", 31, INK), ("Heading 1", 20, INK), ("Heading 2", 13, PURPLE), ("Heading 3", 10, INK)]:
    st = styles[name]
    st.font.name = "Aptos Display" if name != "Heading 3" else "Aptos"
    st.font.size = Pt(size)
    st.font.bold = True
    st.font.color.rgb = RGBColor.from_string(color)
    st.paragraph_format.space_before = Pt(10 if name != "Title" else 0)
    st.paragraph_format.space_after = Pt(4)

header = sec.header.paragraphs[0]
header.alignment = WD_ALIGN_PARAGRAPH.RIGHT
r = header.add_run("CODESAGE AI  /  PROJECT OVERVIEW")
r.bold = True; r.font.name = "Aptos"; r.font.size = Pt(8); r.font.color.rgb = RGBColor.from_string(PURPLE)
footer = sec.footer.paragraphs[0]
footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = footer.add_run("CodeSage AI  •  Product concept and current project scope  •  ")
r.font.size = Pt(8); r.font.color.rgb = RGBColor.from_string(MUTED)
fld = OxmlElement("w:fldSimple"); fld.set(qn("w:instr"), "PAGE")
footer._p.append(fld)

def shade(cell, fill):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd"); shd.set(qn("w:fill"), fill); tc_pr.append(shd)

def margins(cell, top=100, start=120, bottom=100, end=120):
    tc = cell._tc; tcPr = tc.get_or_add_tcPr()
    mar = OxmlElement("w:tcMar")
    for side, value in (("top", top), ("start", start), ("bottom", bottom), ("end", end)):
        el = OxmlElement("w:" + side); el.set(qn("w:w"), str(value)); el.set(qn("w:type"), "dxa"); mar.append(el)
    tcPr.append(mar)

def bullet(text):
    p = doc.add_paragraph(style="List Bullet")
    p.paragraph_format.left_indent = Inches(.2)
    p.paragraph_format.first_line_indent = Inches(-.12)
    p.paragraph_format.space_after = Pt(2)
    p.add_run(text)
    return p

def table(headers, rows, widths=None, font_size=9):
    t = doc.add_table(rows=1, cols=len(headers))
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.autofit = False
    for i, h in enumerate(headers):
        c = t.rows[0].cells[i]; shade(c, PURPLE); margins(c)
        c.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
        rr = c.paragraphs[0].add_run(h); rr.bold = True; rr.font.size = Pt(font_size); rr.font.color.rgb = RGBColor(255,255,255)
    for idx, row in enumerate(rows):
        cells = t.add_row().cells
        for i, val in enumerate(row):
            c = cells[i]; margins(c); c.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            if idx % 2 == 0: shade(c, "F7F8FB")
            p = c.paragraphs[0]; p.paragraph_format.space_after = Pt(0)
            rr = p.add_run(val); rr.font.size = Pt(font_size); rr.font.color.rgb = RGBColor.from_string(INK)
    if widths:
        for row in t.rows:
            for i, width in enumerate(widths): row.cells[i].width = Inches(width)
    doc.add_paragraph().paragraph_format.space_after = Pt(0)
    return t

def caption(text):
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_after = Pt(7)
    r = p.add_run(text); r.italic = True; r.font.size = Pt(8); r.font.color.rgb = RGBColor.from_string(MUTED)

def add_image(path, alt, width=6.6):
    p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_after = Pt(0)
    run = p.add_run(); inline = run.add_picture(str(path), width=Inches(width))
    inline._inline.docPr.set("descr", alt)

# Page 1 — purpose and problem
p = doc.add_paragraph(); p.paragraph_format.space_before = Pt(22); p.paragraph_format.space_after = Pt(5)
r = p.add_run("PRODUCT OVERVIEW  ·  DECEMBER 2026"); r.bold = True; r.font.size = Pt(9); r.font.color.rgb = RGBColor.from_string(PURPLE)
p = doc.add_paragraph(style="Title"); p.add_run("CodeSage AI")
p = doc.add_paragraph(); p.paragraph_format.space_after = Pt(11)
r = p.add_run("Understand a codebase. Move forward with confidence."); r.font.size = Pt(16); r.font.bold = True; r.font.color.rgb = RGBColor.from_string(PURPLE)
p = doc.add_paragraph("CodeSage AI is a developer workspace for making existing software easier to understand and safer to change. It brings repository analysis, code-aware questions, architecture and API discovery, and engineering documentation into one workflow.")
p.paragraph_format.space_after = Pt(11)

doc.add_heading("The problem it solves", level=1)
doc.add_paragraph("Teams inherit systems that were built over years: the original authors may have moved on, documentation may be incomplete, and important behavior can be spread across services and folders. Before a developer can make a change, they often have to reconstruct how the system works.")
table(["Common challenge", "What it costs the team"], [
    ("Unfamiliar or legacy code", "Longer onboarding and more time spent tracing behavior."),
    ("Scattered business logic and dependencies", "Changes can miss downstream effects or hidden assumptions."),
    ("Out-of-date documentation and API knowledge", "Engineers repeat discovery work and rely on a few long-tenured teammates."),
    ("Limited tests around unfamiliar areas", "Refactoring and fixes feel risky, so technical debt persists."),
], [2.45, 4.15], 9)

doc.add_heading("What CodeSage does", level=1)
doc.add_paragraph("A team connects a repository by HTTPS URL or ZIP, analyzes its files, and then explores the resulting project context. Depending on the repository and configuration, the workspace can surface a project summary, architecture and folder views, API and data-model information, and a chat interface for asking code questions. It can also help draft tests, documentation, refactoring suggestions, and pull-request feedback.")

doc.add_heading("Who can use it", level=1)
table(["Role", "Useful for"], [
    ("Software engineers", "Getting oriented in an inherited service, tracing a feature, or planning a change."),
    ("Tech leads and architects", "Sharing system context and reviewing dependencies or design boundaries."),
    ("QA and test engineers", "Finding test targets, generating draft cases, and spotting coverage gaps."),
    ("Platform and maintenance teams", "Understanding APIs, data models, and operationally important code paths."),
    ("Consultants and new team members", "Building a first-pass map of a project before making recommendations or edits."),
], [2.15, 4.45], 9)

# Page 2 — benefits and workflow
doc.add_page_break()
doc.add_heading("Why teams use it", level=1)
doc.add_paragraph("CodeSage is designed to reduce the time between opening an unfamiliar repository and making an informed engineering decision. It gives a team a shared place to investigate the code and turn what it learns into working artifacts.")
table(["Outcome", "How the product helps"], [
    ("Faster understanding", "Ask focused questions and navigate summaries, folders, architecture, APIs, and data models."),
    ("Knowledge that is easier to share", "Keep code explanations and generated documentation close to the repository workspace."),
    ("More deliberate changes", "Use dependency context, draft tests, and review feedback to inform human-led engineering work."),
    ("Less repeated discovery", "Make common investigation paths available to teammates instead of relying only on individual memory."),
], [2.0, 4.6], 9)

doc.add_heading("Typical workflow", level=1)
table(["Step", "What happens"], [
    ("1 · Connect", "Add a repository by HTTPS URL or upload a ZIP archive."),
    ("2 · Analyze", "The API reads supported project files and builds a repository summary and source context."),
    ("3 · Explore", "Review the repository page, architecture layers, API endpoints, data models, and folder structure."),
    ("4 · Ask and generate", "Use AI chat and request draft tests, documentation, refactoring ideas, or pull-request review."),
    ("5 · Validate", "Review generated output, run it through the team's normal checks, and decide what to adopt."),
], [.95, 5.65], 9)

doc.add_heading("Example use cases", level=1)
table(["Question or task", "CodeSage can help the team…"], [
    ("“Where does authentication happen?”", "Trace relevant files and explain the flow using repository context."),
    ("“What APIs does this service expose?”", "Browse detected controllers, routes, methods, parameters, and responses."),
    ("“How do these modules relate?”", "Review the analyzed architecture and dependency information."),
    ("“What should we test before changing this?”", "Draft unit or integration tests for a developer to review and run."),
    ("“What stands out in this patch?”", "Summarize a supplied diff and point to potential issues for human review."),
], [2.55, 4.05], 8.6)

p = doc.add_paragraph()
p.paragraph_format.space_before = Pt(6)
r = p.add_run("Generated answers and code are suggestions. Engineers should verify them against the source and run the project's own tests and security checks.")
r.italic = True; r.font.size = Pt(9); r.font.color.rgb = RGBColor.from_string(MUTED)

# Page 3 — real current product screenshots + current implementation boundaries
doc.add_page_break()
doc.add_heading("A look at the current product", level=1)
doc.add_paragraph("The images below are screenshots of the running CodeSage web app. The landing page contains illustrative interface content; names, usage figures, security badges, and customer references shown in the product mockup are not verified product claims.")
add_image(ASSETS / "codesage-landing-hero.png", "Screenshot of the CodeSage AI landing page hero and code illustration")
caption("Current landing page · real interface screenshot; illustrative in-product copy is not a verified product metric")

doc.add_heading("How the project is built", level=1)
doc.add_paragraph("The current project pairs a Next.js and TypeScript web client with an ASP.NET Core 8 Web API. The API is organized as a modular monolith and uses EF Core for persistence. Local development uses SQLite; PostgreSQL is available by configuration. Repository source files and local data are stored under the API's data directory in development.")
table(["Area", "Current implementation"], [
    ("Web client", "Next.js, React, and TypeScript pages with a shared product workspace."),
    ("API and persistence", "ASP.NET Core 8, modular API, EF Core, SQLite default, optional PostgreSQL."),
    ("Authentication", "JWT-based sessions; a development demo workspace is available locally."),
    ("AI behavior", "Configurable OpenAI or Anthropic provider; without credentials, a local retrieval-based fallback is used."),
    ("Repository flow", "HTTPS clone and ZIP upload, analysis, repository chat, and generated engineering artifacts are wired to the API."),
], [1.7, 4.9], 8.5)

doc.add_heading("Current scope to keep in mind", level=1)
doc.add_paragraph("This is an actively developed product prototype. GitHub and GitLab OAuth, password-reset email delivery, and billing checkout still need provider credentials and callback or webhook setup. Repository analysis runs synchronously in the API process today; durable background jobs, managed production storage, and production secrets need deployment work. AI response quality depends on provider configuration and the code context that can be extracted from a repository.")

doc.core_properties.title = "CodeSage AI — Project Overview"
doc.core_properties.subject = "Purpose, users, value, workflow, architecture, and current scope"
doc.core_properties.author = "CodeSage AI"
doc.core_properties.keywords = "legacy code, codebase analysis, developer tools, project overview"
doc.save(OUT)
print(OUT)
