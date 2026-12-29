#Requires AutoHotkey v2.0
#SingleInstance Off

; Short-lived script that optionally writes its received args, waits briefly, and exits on its own.
delayMs := 600
if A_Args.Length >= 1 && IsInteger(A_Args[1]) {
    delayMs := Integer(A_Args[1])
}
if A_Args.Length >= 2 && A_Args[2] != "" {
    outPath := A_Args[2]
    try FileDelete(outPath)
    joined := ""
    for index, val in A_Args {
        joined .= (index > 1 ? "|" : "") val
    }
    FileAppend(joined, outPath, "UTF-8")
}

Sleep(delayMs)
ExitApp(0)
