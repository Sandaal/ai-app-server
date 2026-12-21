"""Makes the media benchmark set: charts with known values and spoken
recordings with known facts at known times, and questions.json.

Run in a container with matplotlib, espeak-ng and ffmpeg (run.sh does this):

    python make_set.py OUT_DIR
"""
import io
import json
import os
import subprocess
import sys
import zipfile

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.backends.backend_pdf import PdfPages  # noqa: E402

out = sys.argv[1]
docs = os.path.join(out, "docs")
os.makedirs(docs, exist_ok=True)
plt.rcParams.update({"font.size": 12, "svg.fonttype": "none"})
questions = []


def q(text, source, answers, page=None, at=None):
    questions.append({"q": text, "source": source, "answers": answers, "page": page, "at": at})


def bar(ax, title, labels, values, ylabel, horizontal=False):
    (ax.barh if horizontal else ax.bar)(labels, values, color="#4472c4")
    ax.set_title(title)
    (ax.set_xlabel if horizontal else ax.set_ylabel)(ylabel)


# --- picture files -----------------------------------------------------------
fig, ax = plt.subplots(figsize=(7, 4.5))
bar(ax, "Q3 sales by region", ["North", "South", "East", "West"], [72, 45, 63, 81], "Sales ($ thousands)")
for i, v in enumerate([72, 45, 63, 81]):
    ax.text(i, v + 1, str(v), ha="center")
fig.savefig(os.path.join(docs, "q3-sales.png"), dpi=110, bbox_inches="tight"); plt.close(fig)
q("Which region had the highest Q3 sales?", "q3-sales.png", ["west"])
q("What were Q3 sales in the South region?", "q3-sales.png", ["45"])

fig, ax = plt.subplots(figsize=(7, 4.5))
months, users = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"], [12.4, 13.1, 14.8, 16.2, 15.7, 17.9]
ax.plot(months, users, marker="o"); ax.set_title("Monthly active users (thousands)"); ax.set_ylabel("Users (k)")
for m, u in zip(months, users):
    ax.annotate(f"{u}", (m, u), textcoords="offset points", xytext=(0, 7), ha="center")
fig.savefig(os.path.join(docs, "active-users.png"), dpi=110, bbox_inches="tight"); plt.close(fig)
q("How many monthly active users were there in April?", "active-users.png", ["16.2", "16,200", "16200"])
q("In which month did monthly active users fall?", "active-users.png", ["may"])

fig, ax = plt.subplots(figsize=(6, 6))
ax.pie([45, 25, 18, 12], labels=["Salaries", "Equipment", "Travel", "Training"], autopct="%d%%"); ax.set_title("Project budget split")
fig.savefig(os.path.join(docs, "budget-split.png"), dpi=110, bbox_inches="tight"); plt.close(fig)
q("What share of the project budget goes to travel?", "budget-split.png", ["18"])
q("What is the smallest part of the project budget?", "budget-split.png", ["training"])

fig, ax = plt.subplots(figsize=(7, 4.5))
bar(ax, "Support tickets by category, November", ["Billing", "Login", "Shipping", "Returns", "Other"], [134, 87, 211, 59, 23], "Tickets", horizontal=True)
for i, v in enumerate([134, 87, 211, 59, 23]):
    ax.text(v + 3, i, str(v), va="center")
fig.savefig(os.path.join(docs, "tickets.png"), dpi=110, bbox_inches="tight"); plt.close(fig)
q("Which category had the most support tickets in November?", "tickets.png", ["shipping"])
q("How many login tickets were there in November?", "tickets.png", ["87"])

fig, ax = plt.subplots(figsize=(8, 3))
ax.axis("off"); ax.set_title("Purchase approval process")
steps = ["Request", "Team lead", "Finance", "Director\n(over $5,000)", "Order placed"]
for i, s in enumerate(steps):
    ax.text(i * 2.2, 0, s, ha="center", va="center", bbox=dict(boxstyle="round", fc="#dde6f5"))
    if i:
        ax.annotate("", xy=(i * 2.2 - 0.75, 0), xytext=((i - 1) * 2.2 + 0.75, 0), arrowprops=dict(arrowstyle="->"))
ax.set_xlim(-1, 9.8); ax.set_ylim(-1, 1)
fig.savefig(os.path.join(docs, "approval-flow.png"), dpi=110, bbox_inches="tight"); plt.close(fig)
q("In the purchase approval process, who approves right after the team lead?", "approval-flow.png", ["finance"])
q("Above what amount must a director approve a purchase?", "approval-flow.png", ["5,000", "5000"])

# --- a PDF with drawn (vector) charts: page 1 is text ------------------------
with PdfPages(os.path.join(docs, "annual-report.pdf")) as pdf:
    fig = plt.figure(figsize=(8.5, 11)); fig.text(0.1, 0.9, "Annual operations report", fontsize=20)
    fig.text(0.1, 0.85, "This report covers energy use, staffing and customer satisfaction.", fontsize=12)
    pdf.savefig(fig); plt.close(fig)
    fig, ax = plt.subplots(figsize=(8.5, 6))
    years, kwh = ["2021", "2022", "2023", "2024", "2025"], [410, 388, 352, 331, 297]
    bar(ax, "Energy use per year (MWh)", years, kwh, "MWh")
    for i, v in enumerate(kwh):
        ax.text(i, v + 4, str(v), ha="center")
    pdf.savefig(fig); plt.close(fig)
    fig, ax = plt.subplots(figsize=(8.5, 6))
    x = range(4)
    ax.bar([i - 0.2 for i in x], [22, 31, 18, 27], width=0.4, label="2024")
    ax.bar([i + 0.2 for i in x], [25, 29, 24, 33], width=0.4, label="2025")
    ax.set_xticks(list(x), ["Nursing", "Admin", "IT", "Facilities"]); ax.legend(); ax.set_title("Staff by department")
    for i, (a, b) in enumerate(zip([22, 31, 18, 27], [25, 29, 24, 33])):
        ax.text(i - 0.2, a + 0.5, str(a), ha="center"); ax.text(i + 0.2, b + 0.5, str(b), ha="center")
    pdf.savefig(fig); plt.close(fig)
    fig, ax = plt.subplots(figsize=(8.5, 6))
    qs, sat = ["Q1", "Q2", "Q3", "Q4"], [7.1, 7.4, 6.8, 7.9]
    ax.plot(qs, sat, marker="s", color="#c00000"); ax.set_ylim(6, 8.5); ax.set_title("Customer satisfaction score (out of 10), 2025")
    for a, b in zip(qs, sat):
        ax.annotate(f"{b}", (a, b), textcoords="offset points", xytext=(0, 8), ha="center")
    pdf.savefig(fig); plt.close(fig)
q("How much energy was used in 2025, in MWh?", "annual-report.pdf", ["297"], page=2)
q("In which year was energy use highest?", "annual-report.pdf", ["2021"], page=2)
q("How many IT staff were there in 2025?", "annual-report.pdf", ["24"], page=3)
q("Which department had fewer staff in 2025 than in 2024?", "annual-report.pdf", ["admin"], page=3)
q("What was the customer satisfaction score in Q3 2025?", "annual-report.pdf", ["6.8"], page=4)
q("In which quarter of 2025 was customer satisfaction highest?", "annual-report.pdf", ["q4", "fourth"], page=4)

# --- a Word file with a chart as a picture ------------------------------------
fig, ax = plt.subplots(figsize=(7, 4.5))
bar(ax, "Average delivery time by carrier (days)", ["Nordpost", "SwiftShip", "CargoLine"], [3.4, 2.1, 4.6], "Days")
for i, v in enumerate([3.4, 2.1, 4.6]):
    ax.text(i, v + 0.05, str(v), ha="center")
img = io.BytesIO(); fig.savefig(img, format="png", dpi=110, bbox_inches="tight"); plt.close(fig)
W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
with zipfile.ZipFile(os.path.join(docs, "carrier-review.docx"), "w") as z:
    z.writestr("[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="png" ContentType="image/png"/><Default Extension="xml" ContentType="application/xml"/></Types>')
    z.writestr("word/document.xml", f'<w:document {W}><w:body><w:p><w:r><w:t>Carrier review. The chart below compares our carriers.</w:t></w:r></w:p></w:body></w:document>')
    z.writestr("word/_rels/document.xml.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/></Relationships>')
    z.writestr("word/media/image1.png", img.getvalue())
q("Which carrier delivers fastest on average?", "carrier-review.docx", ["swiftship"])
q("What is CargoLine's average delivery time?", "carrier-review.docx", ["4.6"])

# --- recordings: sentences spoken at known times -------------------------------
recordings = {
    "ops-standup.mp3": [
        (0, "Good morning, this is the operations stand-up for Tuesday."),
        (25, "The warehouse in Leeds is closed on Friday for a safety inspection."),
        (55, "Our on-time delivery rate last week was ninety-four percent."),
        (90, "Priya will lead the new returns project starting next month."),
        (125, "That's all for today. Thanks everyone."),
    ],
    "board-call.mp3": [
        (0, "Welcome to the quarterly board call."),
        (30, "The board approved a marketing budget of two hundred thousand dollars."),
        (70, "We will open an office in Lisbon in March."),
        (110, "The next board call is on the fourteenth of April."),
        (140, "Thank you, the call is closed."),
    ],
    "safety-briefing.mp3": [
        (0, "This is the site safety briefing."),
        (20, "Hard hats are required in zone C at all times."),
        (60, "The fire assembly point is the north car park."),
        (95, "Report every incident to Marcus within one hour."),
        (130, "Stay safe. End of briefing."),
    ],
}
for name, lines in recordings.items():
    parts = []
    for i, (start, text) in enumerate(lines):
        wav = f"/tmp/{name}.{i}.wav"
        subprocess.run(["espeak-ng", "-s", "150", "-w", wav, text], check=True)
        parts.append((start, wav))
    # Place each sentence at its time: pad with silence between them.
    inputs, filters = [], []
    for i, (start, wav) in enumerate(parts):
        inputs += ["-i", wav]
        filters.append(f"[{i}]adelay={start * 1000}|{start * 1000}[a{i}]")
    mix = "".join(f"[a{i}]" for i in range(len(parts))) + f"amix=inputs={len(parts)}:normalize=0"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", *inputs, "-filter_complex", ";".join(filters) + ";" + mix,
                    "-ac", "1", "-ar", "16000", "-b:a", "32k", os.path.join(docs, name)], check=True)
q("When is the Leeds warehouse closed?", "ops-standup.mp3", ["friday"], at=25)
q("What was the on-time delivery rate last week?", "ops-standup.mp3", ["94", "ninety-four", "ninety four"], at=55)
q("Who will lead the returns project?", "ops-standup.mp3", ["priya"], at=90)
q("What marketing budget did the board approve?", "board-call.mp3", ["200,000", "200000", "two hundred thousand", "200 000", "$200k", "200k"], at=30)
q("Where will the new office open?", "board-call.mp3", ["lisbon"], at=70)
q("When is the next board call?", "board-call.mp3", ["14", "fourteenth"], at=110)
q("Where are hard hats required?", "safety-briefing.mp3", ["zone c"], at=20)
q("Where is the fire assembly point?", "safety-briefing.mp3", ["north car park"], at=60)
q("Who must incidents be reported to?", "safety-briefing.mp3", ["marcus"], at=95)

json.dump(questions, open(os.path.join(out, "questions.json"), "w"), indent=1)
print(f"{len(questions)} questions, {len(os.listdir(docs))} documents")
