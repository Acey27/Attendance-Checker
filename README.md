# School Attendance Checker

A simple Flask attendance app that works in a phone or computer browser. It reads the printed text on a complete school ID card with OCR. It does not use QR codes.

## Run locally

1. Install Python 3.10 or newer.
2. Open a terminal in this folder.
3. Create and activate a virtual environment:

   ```bash
   python -m venv .venv
   # Windows PowerShell
   .venv\Scripts\Activate.ps1
   ```

4. Install dependencies: `pip install -r requirements.txt`
5. Start the server: `python app.py`
6. Open `http://127.0.0.1:5000` on the same computer.

## Build a downloadable Windows app

The project can be packaged as a Windows desktop app. The build creates a folder
containing `Attendance Checker.exe`; copy or zip that folder to distribute it.
Python is not required on the computer that runs the packaged app.

In PowerShell, from this folder, run:

```powershell
.\build_windows.ps1
```

The result is created at `dist\Attendance Checker\Attendance Checker.exe`.
Windows SmartScreen may show a warning because locally built apps are not
code-signed. The app opens the attendance screen in the computer's default
browser and stores records in
`%LOCALAPPDATA%\Attendance Checker\attendance.json`.

The packaged build is currently Windows-only. A macOS or Linux build must be
created on that operating system because PyInstaller builds are platform
specific.

## Install on a phone

The browser version is also a Progressive Web App (PWA). Host it at an HTTPS
address, open that address in the phone browser, and install it:

- **Android/Chrome:** tap the browser menu, then **Install app** or **Add to Home screen**.
- **iPhone/Safari:** tap **Share**, then **Add to Home Screen**.

The app must be served over HTTPS for phone camera access and reliable
installation. `127.0.0.1` is secure only on the computer running Flask; it is
not the phone. A local network HTTPS setup or a hosted deployment is required
for scanning from a phone.

To open it from a phone on the same Wi-Fi, find the computer's local IP address and open the app on the phone. Camera access requires a secure context: `http://127.0.0.1:5000` works on the computer running Flask, but `http://YOUR-IP:5000` usually does not work on a phone. For phone scanning, serve the app through HTTPS (for example with a local HTTPS reverse proxy or a trusted tunnel), allow the browser's camera permission, and reload the page. If HTTPS is not available, manual entry always works.

The camera captures the complete ID card and uses Tesseract.js OCR in the browser. Press **Start camera**, hold the complete card inside the guide, and press **Read ID**. The OCR result must contain an LRN from `STUDENTS` in [users.py](users.py). The LRN is then sent to Flask, which matches it against the hardcoded student dictionary and records attendance. OCR also reads the printed name, grade, and section on the card; the verified values displayed by the app come from the matching Python record. Use good lighting, avoid glare, and hold the card steady. Press **Stop camera** whenever the camera is no longer needed.

For a quick local test, Flask can create a temporary HTTPS certificate:

```powershell
$env:FLASK_HTTPS = "1"
py app.py
```

Then open `https://YOUR-COMPUTER-IP:5000` on the phone, continue past the browser's self-signed certificate warning, grant camera permission, and press **Start camera**. A trusted HTTPS tunnel is recommended for regular use.

## Customize people

Edit [users.py](users.py). Add a login entry to `LOGIN_USERS`, and add students to `STUDENTS` with their exact LRN:

```python
{
    "lrn": "123456789001",
    "name": "Maria Santos",
    "grade_level": "Grade 10",
    "section": "Sampaguita",
}
```

Example login password is `SPSTEM`. Change it before real use. Attendance records are saved in [attendance.json](attendance.json), with one record per student per date. Dates and times use the school's Asia/Manila timezone. No database is used.

The attendance page also includes a daily roster table. Students begin as `ABSENT`, and their row changes to `PRESENT` with the check-in time after a successful LRN check-in. The table is rebuilt from `attendance.json` whenever the page is opened.

Attendance time rules:

- `7:16 AM` is `PRESENT` / `ON TIME`.
- `7:17 AM` through `10:59 AM` is `PRESENT` / `LATE`.
- `11:00 AM` through `12:59 PM` is `ABSENT` / `OUTSIDE CLASS HOURS`.
- `1:00 PM` is `PRESENT` / `ON TIME`.
- `1:01 PM` through `4:59 PM` is `PRESENT` / `LATE`.
- `5:00 PM` onward is `ABSENT` / `OUTSIDE CLASS HOURS`.
