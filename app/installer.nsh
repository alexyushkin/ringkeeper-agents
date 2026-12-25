; Before files are replaced or removed, a running app is asked to close. It finishes what it is writing and stops its AIs. This
; waits for it, at most a minute.
!macro closeApp
  ${If} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --quit'
  ${EndIf}
!macroend

!macro customInit
  !insertmacro closeApp
!macroend

!macro customUnInit
  !insertmacro closeApp
!macroend

; An update also runs this, to remove the old files. Only when the user really removes the app does it stop starting with the
; computer. What the helper kept, and its keys, stay for the next time.
!macro customUnInstall
  ${IfNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "com.ringkeeper.agents"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "com.ringkeeper.agents"
  ${EndIf}
!macroend
