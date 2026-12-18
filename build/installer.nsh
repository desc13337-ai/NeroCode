!macro customInstall
  SetOutPath "$INSTDIR"
  CreateDirectory "$SMPROGRAMS\CrabCode"
  CreateShortCut "$DESKTOP\CrabCode.lnk" "$INSTDIR\CrabCode.exe" "" "$INSTDIR\CrabCode.exe" 0 "" "" "CrabCode"
  CreateShortCut "$SMPROGRAMS\CrabCode\CrabCode.lnk" "$INSTDIR\CrabCode.exe" "" "$INSTDIR\CrabCode.exe" 0 "" "" "CrabCode"
  System::Call 'shell32::SHChangeNotify(i, i, i, i) v (0x08000000, 0, 0, 0)'
!macroend

!macro customUnInstall
  Delete "$DESKTOP\CrabCode.lnk"
  RMDir /r "$SMPROGRAMS\CrabCode"
  System::Call 'shell32::SHChangeNotify(i, i, i, i) v (0x08000000, 0, 0, 0)'
!macroend
