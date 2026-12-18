; Refreshes the Windows icon cache after installing/updating Güire so that
; Explorer and the taskbar immediately show the new icon.
!macro NSIS_HOOK_POSTINSTALL
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  nsExec::ExecToLog 'ie4uinit.exe -show'
!macroend
