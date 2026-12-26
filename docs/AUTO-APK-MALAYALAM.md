# Automatic APK update (Malayalam)

Website version (`lib/version.ts`) മാറുമ്പോൾ GitHub Actions താനേ:
1. Download APK version website version-മായി ഒത്തുനോക്കും.
2. വ്യത്യാസമുണ്ടെങ്കിൽ APK പുതിയ version-ൽ rebuild ചെയ്ത് sign ചെയ്യും.
3. Camera/mic (Chrome site permission വഴി TWA delegation), notifications,
   location permission-കൾ check ചെയ്യും.
4. പുതിയ APK website download-ലേക്ക് commit ചെയ്യും. Vercel താനേ deploy ചെയ്യും.

## ഒരിക്കൽ മാത്രം ചെയ്യേണ്ടത് (user step)
GitHub repo > Settings > Secrets and variables > Actions > New repository secret:
- `TWA_KEYSTORE_BASE64` - permanent release keystore-ന്റെ base64
- `TWA_KEYSTORE_PASSWORD`
- `TWA_KEY_ALIAS`
- `TWA_KEY_PASSWORD`

Key repo-യിലോ chat-ലോ ഇടരുത്. Key നഷ്ടപ്പെട്ടാൽ പഴയ app update ആകില്ല;
keystore backup സുരക്ഷിതമായി സൂക്ഷിക്കുക.

Secrets ഇല്ലെങ്കിൽ workflow വ്യക്തമായ error കാണിച്ച് നിൽക്കും, തെറ്റായ APK
publish ചെയ്യില്ല.

## Workflow file ചേർക്കുക
Muse GitHub App-ന് workflows permission ഇല്ലാത്തതിനാൽ workflow file
`docs/twa-apk-auto-workflow.yml` ആയാണ് വെച്ചിരിക്കുന്നത്. GitHub-ൽ
`.github/workflows/twa-apk-auto.yml` എന്ന പേരിൽ അതേ content ചേർത്താൽ
automatic update തുടങ്ങും. അല്ലെങ്കിൽ Muse app-ന് workflows permission
കൊടുത്താൽ അടുത്ത തവണ push ചെയ്യാം.
