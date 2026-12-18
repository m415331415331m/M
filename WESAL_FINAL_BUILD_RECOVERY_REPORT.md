# WESAL Final Build Recovery Report

## GitHub Actions Comparison: Run `#12` (`58bf5d1`) vs Run `#13` (`547ce45` / `v2.4.0-13`)

| Workflow Job | Run `#12` (`58bf5d1`) | Run `#13` (`547ce45`) | Published Asset (`v2.4.0-13`) |
|---|---|---|---|
| Verify Code, Size Budget & Web | PASS | PASS | `WESAL-Web-Production.tar.gz` (**2.71 MB**) |
| WESAL Customer Android APK/AAB | FAIL (step 9) | **PASS** | APK **56.69 MB**, AAB **38.90 MB** |
| WESAL Driver Android APK/AAB | PASS | **PASS** | APK **55.99 MB**, AAB **38.23 MB** |
| WESAL Windows Desktop EXE | FAIL (step 6 NSIS) | **PASS** | `WESAL-Desktop-Setup.exe` (**84.17 MB**) |
| WESAL Customer iOS IPA | Cancelled | **FAIL** (step 8, non-blocking) | Missing from release |
| WESAL Driver iOS IPA | Cancelled | **FAIL** (step 8, non-blocking) | Missing from release |
| Publish Stable Release | FAIL (step 4) | **PASS** | Release `v2.4.0-13` published |

- **Raw Job Logs**: GitHub REST API returned HTTP **`403`** without repo admin token — exact macOS step 8 error line for iOS cannot be inspected from this environment and is marked **BLOCKED**.
- **Local Web Production Build**: `compile_applet` PASS, `WESAL-Web-Production.tar.gz` = **`1.8 MB`** (`dist/` = `2.9 MB`).
