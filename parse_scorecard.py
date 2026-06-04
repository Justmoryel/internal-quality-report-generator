import json
import re
import sys
from datetime import date, datetime

import openpyxl


SUMMARY_LABELS = {
    "total points earned",
    "total possible points",
    "total percentage",
    "qc mods scorecard",
    "score",
    "points possible",
    "notes",
    "scoring",
}


def normalized(value):
    if value is None:
        return ""
    return re.sub(r"\s+", " ", str(value).replace("\xa0", " ")).strip()


def as_number(value):
    if value is None or value == "":
        return None
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = normalized(value).replace("%", "")
    try:
        return float(text)
    except ValueError:
        return None


def as_date_text(value):
    if value is None:
        return ""
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    text = normalized(value)
    match = re.search(r"(\d{1,2}/\d{1,2}/\d{2,4})", text)
    if match:
        raw = match.group(1)
        for fmt in ("%m/%d/%y", "%m/%d/%Y"):
            try:
                return datetime.strptime(raw, fmt).date().isoformat()
            except ValueError:
                pass
        return raw
    return text.replace("Date of Evaluation:", "").strip()


def get_display(ws, row, col):
    for merged in ws.merged_cells.ranges:
        if merged.min_row <= row <= merged.max_row and merged.min_col <= col <= merged.max_col:
            return ws.cell(merged.min_row, merged.min_col).value
    return ws.cell(row, col).value


def find_label(ws, label):
    needle = label.lower()
    for row in ws.iter_rows():
        for cell in row:
            text = normalized(cell.value).lower()
            if needle in text:
                return cell
    return None


def value_near_label(ws, label, max_cols=5):
    cell = find_label(ws, label)
    if not cell:
        return None
    label_text = normalized(cell.value)
    if ":" in label_text:
        after = label_text.split(":", 1)[1].strip()
        if after:
            return after
    for col in range(cell.column + 1, min(ws.max_column, cell.column + max_cols) + 1):
        value = get_display(ws, cell.row, col)
        text = normalized(value)
        if text and text != label_text:
            return value
    return None


def find_header_columns(ws):
    best = None
    for row in range(1, min(ws.max_row, 80) + 1):
        cols = {}
        for col in range(1, ws.max_column + 1):
            text = normalized(get_display(ws, row, col)).lower()
            if text == "score":
                cols["score"] = col
            elif "points possible" in text:
                cols["points"] = col
            elif text == "notes":
                cols["notes"] = col
        if "score" in cols and "points" in cols:
            best = {"row": row, **cols}
            break
    return best or {"row": 4, "score": 7, "points": 8, "notes": 9}


def find_left_text(ws, row, max_col):
    texts = []
    for col in range(1, max_col):
        text = normalized(get_display(ws, row, col))
        if text and text.lower() not in SUMMARY_LABELS:
            texts.append(text)
    return texts


def nearest_category(ws, row):
    for r in range(row, 0, -1):
        text = normalized(get_display(ws, r, 2))
        low = text.lower()
        if text and low not in SUMMARY_LABELS and "date of evaluation" not in low and "mods specialist" not in low:
            return text
    return ""


def case_from_filename(file_name):
    match = re.search(r"\bMOD-\d+\b", file_name, re.IGNORECASE)
    return match.group(0).upper() if match else ""


def agent_from_filename(file_name):
    stem = re.sub(r"\.xlsx$", "", file_name, flags=re.IGNORECASE)
    stem = re.sub(r"\bMOD-\d+\b", "", stem, flags=re.IGNORECASE)
    return stem.strip(" -_")


def parse_workbook(path, file_name):
    wb = openpyxl.load_workbook(path, data_only=True)
    ws = wb["2026_Individual_Scorecard"] if "2026_Individual_Scorecard" in wb.sheetnames else wb.active

    agent = normalized(value_near_label(ws, "Mods Specialist")) or agent_from_filename(file_name)
    case_number = normalized(value_near_label(ws, "Case:")) or case_from_filename(file_name)
    if not re.search(r"\bMOD-\d+\b", case_number, re.IGNORECASE):
        case_number = case_from_filename(file_name) or case_number
    evaluation_date = as_date_text(value_near_label(ws, "Date of Evaluation"))

    earned = as_number(value_near_label(ws, "Total Points Earned"))
    possible = as_number(value_near_label(ws, "Total Possible Points"))
    pct_raw = as_number(value_near_label(ws, "Total Percentage"))
    if pct_raw is not None and pct_raw <= 1.5:
        pct_raw *= 100
    qc_percentage = pct_raw
    if qc_percentage is None and earned is not None and possible:
        qc_percentage = earned / possible * 100

    header = find_header_columns(ws)
    missed_items = []
    for row in range(header["row"] + 1, ws.max_row + 1):
        score = as_number(get_display(ws, row, header["score"]))
        points = as_number(get_display(ws, row, header["points"]))
        if points is None or points <= 0:
            continue
        left_text = find_left_text(ws, row, header["score"])
        combined = " ".join(left_text).lower()
        if any(label in combined for label in SUMMARY_LABELS):
            continue
        if score is None:
            continue
        if score < points - 0.0001:
            criterion = left_text[-1] if left_text else f"Row {row}"
            missed_items.append(
                {
                    "caseNumber": case_number,
                    "agentName": agent,
                    "evaluationDate": evaluation_date,
                    "category": nearest_category(ws, row),
                    "criterion": criterion,
                    "score": round(score, 4),
                    "pointsPossible": round(points, 4),
                    "deduction": round(points - score, 4),
                    "notes": normalized(get_display(ws, row, header.get("notes", 9))),
                }
            )

    if qc_percentage is None:
        qc_percentage = 100 if not missed_items else None

    return {
        "id": f"{case_number or file_name}-{agent}",
        "fileName": file_name,
        "caseNumber": case_number,
        "agentName": agent,
        "evaluationDate": evaluation_date,
        "totalPointsEarned": round(earned, 4) if earned is not None else None,
        "totalPointsPossible": round(possible, 4) if possible is not None else None,
        "qcPercentage": round(qc_percentage, 4) if qc_percentage is not None else None,
        "missedItemCount": len(missed_items),
        "missedItems": missed_items,
    }


if __name__ == "__main__":
    try:
        print(json.dumps(parse_workbook(sys.argv[1], sys.argv[2]), ensure_ascii=True))
    except Exception as exc:
        print(json.dumps({"error": str(exc)}), file=sys.stderr)
        sys.exit(1)
