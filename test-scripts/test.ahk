#Requires AutoHotkey v2.0
#SingleInstance Force

SetTimer(MyMacro, 500)
ToolTip("Macro running")
SetTimer(() => ToolTip(), -1000)

MyMacro() {
    ; 这里写你的宏逻辑
    Send("a")
}