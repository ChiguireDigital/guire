; Refresca la caché de iconos de Windows tras instalar/actualizar Güire para que
; el Explorador y la barra de tareas muestren de inmediato el icono nuevo.
!macro NSIS_HOOK_POSTINSTALL
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  nsExec::ExecToLog 'ie4uinit.exe -show'
!macroend
