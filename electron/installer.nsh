; Second shortcut: the same program started as the programming window
!macro customInstall
  CreateShortCut "$SMPROGRAMS\ArmCtrl Programming.lnk" "$INSTDIR\ArmCtrl.exe" "--programming" "$INSTDIR\ArmCtrl.exe" 0
  CreateShortCut "$DESKTOP\ArmCtrl Programming.lnk" "$INSTDIR\ArmCtrl.exe" "--programming" "$INSTDIR\ArmCtrl.exe" 0
!macroend
!macro customUnInstall
  Delete "$SMPROGRAMS\ArmCtrl Programming.lnk"
  Delete "$DESKTOP\ArmCtrl Programming.lnk"
!macroend
