; Extra lines for the installer that electron-builder makes.

!macro customInstall
  WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "InstallLocation" "$INSTDIR"
!macroend

!macro customUnInstall
  ; The copy of the installer that updates start from. Updating keeps it, uninstalling doesn't.
  ${ifNot} ${isUpdated}
    RMDir /r "$LOCALAPPDATA\dayz-loot-editor-updater"
  ${endIf}
!macroend
