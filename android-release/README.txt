MySoulmates — Android TWA release
=================================

package / applicationId : ng.com.mysoulmates.app
versionName             : 1.0.0
versionCode             : 1
host                    : mysoulmates.com.ng
start_url               : /
display                 : standalone (portrait)

Files in this folder
--------------------
app-release-bundle.aab   signed Android App Bundle — upload this to Google Play
app-release-signed.apk   signed APK — install directly on a phone (sideload)
mysoulmates-release.keystore   signing key — KEEP THIS SAFE AND BACK IT UP

Signing key
-----------
file      : mysoulmates-release.keystore
alias     : mysoulmates
storepass : MySoulmates2026!
keypass   : MySoulmates2026!
type      : JKS (PKCS12-compatible), RSA 2048, SHA256withRSA
validity  : 2026-12-06 -> 2054-04-23

SHA-256 fingerprint
-------------------
0D:0B:97:99:0B:45:E7:48:D4:A4:60:D1:0F:A9:1E:CC:94:BC:1F:96:85:20:4E:A4:89:A7:16:C0:0C:CC:7C:3E

Every future update of this app MUST be signed with this same keystore,
otherwise Play rejects the upload.

After the first Play upload
---------------------------
Play Console -> your app -> Test and release -> App integrity -> App signing key
certificate -> copy the SHA-256 fingerprint and put it in
public/.well-known/assetlinks.json in place of REPLACE_WITH_PLAY_APP_SIGNING_SHA256,
then redeploy. Until that is done, installs coming from Play will open with the
browser address bar instead of full-screen.

Release checklist (every new version)
-------------------------------------
1. Bump appVersionCode (+1) and appVersionName in the TWA manifest.
2. Rebuild, re-sign, upload the new .aab.
