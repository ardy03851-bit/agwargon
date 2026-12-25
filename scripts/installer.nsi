; AGwargon installer — native NSIS, no Wine required.
!cd ..

Unicode true
SetCompressor /SOLID lzma
SetCompressorDictSize 64

!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"

!define APP_NAME "AGwargon"
!define APP_VERSION "1.1.4"
!define APP_PUBLISHER "Ardy"
!define APP_EXE "AGwargon.exe"
!define APP_REG "Software\Microsoft\Windows\CurrentVersion\Uninstall\AGwargon"

Name "${APP_NAME} ${APP_VERSION}"
BrandingText "AGwargon — Agent Grind"
OutFile "release/AGwargon-Setup-${APP_VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\AGwargon"
InstallDirRegKey HKCU "Software\AGwargon" "InstallDir"
RequestExecutionLevel user
ShowInstDetails show
ShowUninstDetails show

VIProductVersion "${APP_VERSION}.0"
VIAddVersionKey "ProductName" "${APP_NAME}"
VIAddVersionKey "ProductVersion" "${APP_VERSION}"
VIAddVersionKey "FileDescription" "AGwargon installer"
VIAddVersionKey "FileVersion" "${APP_VERSION}.0"
VIAddVersionKey "CompanyName" "${APP_PUBLISHER}"
VIAddVersionKey "LegalCopyright" "MIT Licensed"

!define MUI_ICON "build/icon.ico"
!define MUI_UNICON "build/icon.ico"
!define MUI_ABORTWARNING
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_BITMAP_NOSTRETCH
!define MUI_WELCOMEPAGE_TITLE "AGwargon ${APP_VERSION}"
!define MUI_WELCOMEPAGE_TEXT "Agent Grind. A local-first agentic workspace for any model, any provider and any MCP server.$\r$\n$\r$\nThis will install AGwargon on your computer. Chats, settings and keys stay on this device."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Launch AGwargon"
!define MUI_FINISHPAGE_LINK "Read the documentation"
!define MUI_FINISHPAGE_LINK_LOCATION "https://github.com"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

Section "AGwargon" SecMain
  SectionIn RO
  DetailPrint "Closing any running copy of AGwargon..."
  nsExec::ExecToLog '"$SYSDIR\taskkill.exe" /IM "${APP_EXE}" /T /F'
  Pop $0
  Sleep 1200
  SetOutPath "$INSTDIR"
  SetOverwrite on
  File /r "release/win-unpacked/*.*"

  WriteUninstaller "$INSTDIR\Uninstall AGwargon.exe"

  CreateDirectory "$SMPROGRAMS\AGwargon"
  CreateShortcut "$SMPROGRAMS\AGwargon\AGwargon.lnk" "$INSTDIR\${APP_EXE}"
  CreateShortcut "$SMPROGRAMS\AGwargon\Uninstall AGwargon.lnk" "$INSTDIR\Uninstall AGwargon.exe"
  CreateShortcut "$DESKTOP\AGwargon.lnk" "$INSTDIR\${APP_EXE}"

  WriteRegStr HKCU "Software\AGwargon" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${APP_REG}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKCU "${APP_REG}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "${APP_REG}" "Publisher" "${APP_PUBLISHER}"
  WriteRegStr HKCU "${APP_REG}" "DisplayIcon" "$INSTDIR\${APP_EXE}"
  WriteRegStr HKCU "${APP_REG}" "UninstallString" '"$INSTDIR\Uninstall AGwargon.exe"'
  WriteRegStr HKCU "${APP_REG}" "QuietUninstallString" '"$INSTDIR\Uninstall AGwargon.exe" /S'
  WriteRegDWORD HKCU "${APP_REG}" "NoModify" 1
  WriteRegDWORD HKCU "${APP_REG}" "NoRepair" 1

  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${APP_REG}" "EstimatedSize" "$0"
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\AGwargon.lnk"
  Delete "$SMPROGRAMS\AGwargon\AGwargon.lnk"
  Delete "$SMPROGRAMS\AGwargon\Uninstall AGwargon.lnk"
  RMDir "$SMPROGRAMS\AGwargon"

  RMDir /r "$INSTDIR"

  DeleteRegKey HKCU "${APP_REG}"
  DeleteRegKey HKCU "Software\AGwargon"
SectionEnd
