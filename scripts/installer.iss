#ifndef SourceDir
  #define SourceDir "..\dist-portable\KlipAdja-Portable"
#endif
#ifndef OutputDir
  #define OutputDir "..\dist-installer"
#endif
#ifndef AppVersion
  #define AppVersion "0.1.0"
#endif

[Setup]
AppId={{8D6B2A1E-5B44-4F9C-9F37-4D8F2A91C701}
AppName=KlipAdja Studio
AppVersion={#AppVersion}
AppPublisher=Adja
DefaultDirName={sd}\KlipAdja
DefaultGroupName=KlipAdja Studio
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir={#OutputDir}
#ifdef AppOnly
OutputBaseFilename=KlipAdja-Setup-{#AppVersion}-x64-AppOnly
#else
OutputBaseFilename=KlipAdja-Setup-{#AppVersion}-x64
#endif
SetupIconFile=..\src-tauri\icons\icon.ico
UninstallDisplayIcon={app}\KlipAdja.exe
Compression=lzma2/fast
SolidCompression=no
WizardStyle=modern

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop shortcut"; GroupDescription: "Additional icons:"

[Dirs]
Name: "{app}\bin"; Permissions: users-modify
Name: "{app}\data"; Permissions: users-modify
Name: "{app}\data\projects"; Permissions: users-modify
Name: "{app}\data\models"; Permissions: users-modify
Name: "{app}\data\fonts"; Permissions: users-modify
Name: "{app}\data\webview2"; Permissions: users-modify

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\KlipAdja Studio"; Filename: "{app}\KlipAdja.exe"; WorkingDir: "{app}"
#ifndef AppOnly
Name: "{autoprograms}\KlipAdja Studio (Web Mode)"; Filename: "{app}\Start-KlipAdja-Web.bat"; WorkingDir: "{app}"
#endif
Name: "{autodesktop}\KlipAdja Studio"; Filename: "{app}\KlipAdja.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\KlipAdja.exe"; Description: "Launch KlipAdja Studio"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: filesandordirs; Name: "{app}\data\webview2"
