// Starts the ballpark without a window when the owner signs in to Windows (see src/login.ts). Windows Script Host runs this file,
// so it is old JScript. Relative paths only: then no character in the folder's name needs escaping for cmd.
var shell = new ActiveXObject('WScript.Shell');
var files = new ActiveXObject('Scripting.FileSystemObject');
shell.CurrentDirectory = files.GetParentFolderName(WScript.ScriptFullName);
if (!files.FolderExists('..\\data')) files.CreateFolder('..\\data');
shell.Run('cmd /c node --import tsx src/index.ts --serve-client > ..\\data\\ballpark.log 2>&1', 0, false);
