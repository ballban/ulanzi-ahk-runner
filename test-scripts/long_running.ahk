#Requires AutoHotkey v2.0
#SingleInstance Off
Persistent

; Keep the process alive silently so the plugin can verify start and stop behavior.
; Optional: write a heartbeat marker if an output file path is passed as arg 1.
if A_Args.Length >= 1 && A_Args[1] != "" {
    markerPath := A_Args[1]
    try FileDelete(markerPath)
    FileAppend("PID=" DllCall("GetCurrentProcessId") "`nARGS=" A_Args.Length "`n", markerPath, "UTF-8")
}

SetTimer(() => {}, 1000)
