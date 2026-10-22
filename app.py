from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path

from flask import Flask, jsonify, redirect, render_template, request, send_from_directory, session, url_for

from users import LOGIN_USERS, STUDENTS

app = Flask(__name__)
app.secret_key = os.environ.get("867078c81a071a777ed4f04206cc1064", "local-development-secret")
SCHOOL_NAME = "ECHAGUE NATIONAL HIGH SCHOOL"
LOCAL_TIMEZONE = timezone(timedelta(hours=8), "Asia/Manila")

DATA_DIR = Path(
    os.environ.get(
        "ATTENDANCE_DATA_DIR",
        str(Path(__file__).resolve().parent),
    )
)
ATTENDANCE_FILE = DATA_DIR / "attendance.json"


def logged_in_user():
    return session.get("login_user")


def find_student(lrn):
    normalized_lrn = "".join(character for character in str(lrn) if character.isdigit())
    return next(
        (student for student in STUDENTS if student["lrn"] == normalized_lrn),
        None,
    )


def load_attendance():
    if not ATTENDANCE_FILE.exists():
        return {}
    try:
        with ATTENDANCE_FILE.open(encoding="utf-8") as file:
            data = json.load(file)
        return data if isinstance(data, dict) else {}
    except (OSError, json.JSONDecodeError):
        app.logger.exception("Could not read attendance.json")
        return {}


def save_attendance(records):
    temporary_file = ATTENDANCE_FILE.with_suffix(".tmp")
    with temporary_file.open("w", encoding="utf-8") as file:
        json.dump(records, file, indent=2)
    temporary_file.replace(ATTENDANCE_FILE)


def local_now():
    return datetime.now(LOCAL_TIMEZONE)


def classify_check_in(check_in_time):
    morning_start = check_in_time.replace(hour=7, minute=16, second=0, microsecond=0)
    morning_end = check_in_time.replace(hour=11, minute=0, second=0, microsecond=0)
    afternoon_start = check_in_time.replace(hour=13, minute=0, second=0, microsecond=0)
    afternoon_end = check_in_time.replace(hour=17, minute=0, second=0, microsecond=0)

    if morning_start <= check_in_time < morning_end:
        return "PRESENT", "ON TIME" if check_in_time.hour == 7 and check_in_time.minute == 16 else "LATE"
    if afternoon_start <= check_in_time < afternoon_end:
        return "PRESENT", "ON TIME" if check_in_time.hour == 13 and check_in_time.minute == 0 else "LATE"
    return "ABSENT", "OUTSIDE CLASS HOURS"


def daily_student_rows():
    now = local_now()
    today = now.strftime("%Y-%m-%d")
    display_date = now.strftime("%B %d, %Y")
    records = load_attendance()
    rows = []
    for student in STUDENTS:
        record = records.get(f"{today}:{student['lrn']}")
        rows.append(
            {
                **student,
                "status": record["status"] if record else "ABSENT",
                "sub_status": record.get("sub_status", "-") if record else "-",
                "date": record["date"] if record else display_date,
                "time": record["time"] if record else now.strftime("%I:%M %p"),
            }
        )
    return rows


@app.route("/", methods=["GET", "POST"])
def login():
    if logged_in_user():
        return redirect(url_for("attendance"))

    error = None
    if request.method == "POST":
        password = request.form.get("password", "")
        user = next((item for item in LOGIN_USERS if item["password"] == password), None)
        if user:
            session["login_user"] = {"name": user["name"], "role": user["role"]}
            return redirect(url_for("welcome"))
        error = "Incorrect password. Please try again."
    return render_template("login.html", error=error, school_name=SCHOOL_NAME)


@app.route("/welcome")
def welcome():
    if not logged_in_user():
        return redirect(url_for("login"))
    return render_template("welcome.html", user=logged_in_user(), school_name=SCHOOL_NAME)


@app.route("/attendance")
def attendance():
    if not logged_in_user():
        return redirect(url_for("login"))
    return render_template(
        "attendance.html",
        user=logged_in_user(),
        school_name=SCHOOL_NAME,
        current_date=local_now().strftime("%A, %B %d, %Y"),
        lrns=[student["lrn"] for student in STUDENTS],
        student_rows=daily_student_rows(),
    )


@app.post("/api/classroom/unlock")
def unlock_classroom():
    if not logged_in_user():
        return jsonify({"error": "Please log in first."}), 401

    payload = request.get_json(silent=True) or {}
    password = str(payload.get("password", ""))
    if not any(item["password"] == password for item in LOGIN_USERS):
        return jsonify({"error": "That password does not unlock the classroom."}), 401
    return jsonify({"unlocked": True})


@app.post("/api/attendance")
def record_attendance():
    if not logged_in_user():
        return jsonify({"error": "Please log in first."}), 401

    payload = request.get_json(silent=True) or {}
    lrn = str(payload.get("lrn", "")).strip()
    if not lrn:
        return jsonify({"error": "Capture the ID or enter the LRN."}), 400

    student = find_student(lrn)
    if not student:
        return jsonify({"error": "No student was found for that LRN."}), 404

    today = local_now().strftime("%Y-%m-%d")
    records = load_attendance()
    key = f"{today}:{student['lrn']}"
    if key in records:
        return jsonify(
            {
                "duplicate": True,
                "student": student,
                "record": records[key],
                "message": f"Already recorded as {records[key]['status']} today.",
            }
        )

    now = local_now()
    if payload.get("classroom_game"):
        status, sub_status = "PRESENT", "CLASSROOM ROLL CALL"
    else:
        status, sub_status = classify_check_in(now)
    record = {
        "date": now.strftime("%B %d, %Y"),
        "time": now.strftime("%I:%M %p"),
        "status": status,
        "sub_status": sub_status,
    }
    records[key] = record
    try:
        save_attendance(records)
    except OSError:
        app.logger.exception("Could not save attendance.json")
        return jsonify({"error": "Attendance could not be saved. Check file permissions."}), 500
    return jsonify(
        {
            "duplicate": False,
            "student": student,
            "record": record,
        }
    )


@app.post("/api/attendance/reset")
def reset_today_attendance():
    if not logged_in_user():
        return jsonify({"error": "Please log in first."}), 401

    today = local_now().strftime("%Y-%m-%d")
    records = load_attendance()
    remaining_records = {
        key: record for key, record in records.items() if not key.startswith(f"{today}:")
    }
    try:
        save_attendance(remaining_records)
    except OSError:
        app.logger.exception("Could not reset today's attendance")
        return jsonify({"error": "Attendance could not be refreshed. Check file permissions."}), 500
    return jsonify({"message": "Today's attendance was reset."})


@app.get("/logout")
def logout():
    session.clear()
    return redirect(url_for("login"))


@app.get("/service-worker.js")
def service_worker():
    return send_from_directory(app.static_folder, "service-worker.js", mimetype="application/javascript")


if __name__ == "__main__":
    use_https = os.environ.get("FLASK_HTTPS", "").lower() in {"1", "true", "yes"}
    app.run(
        host="0.0.0.0",
        port=5000,
        debug=True,
        ssl_context="adhoc" if use_https else None,
    )
 