// Opens the ballpark's page, and first starts the ballpark without a window if it isn't running. For a shortcut (see README).
// Windows Script Host runs this file, so it is old JScript.
var shell = new ActiveXObject('WScript.Shell');
var files = new ActiveXObject('Scripting.FileSystemObject');
shell.CurrentDirectory = files.GetParentFolderName(WScript.ScriptFullName);

function port() {
  var env = shell.Environment('Process')('BALLPARK_PORT');
  if (env) return env;
  try { return /"port"\s*:\s*(\d+)/.exec(files.OpenTextFile('..\\ballpark.local.json').ReadAll())[1]; } catch (e) { return '4410'; }
}
var url = 'http://127.0.0.1:' + port() + '/';

function up() {
  try {
    var r = new ActiveXObject('WinHttp.WinHttpRequest.5.1');
    r.SetTimeouts(1000, 1000, 1000, 3000);
    r.Open('GET', url, false);
    r.Send();
    return r.Status === 200;
  } catch (e) { return false; }
}

var running = up();
if (!running) {
  shell.Run('wscript.exe //B //E:JScript login.js');
  for (var i = 0; i < 60 && !running; i++) { WScript.Sleep(500); running = up(); }
}
if (running) shell.Run(url);
else shell.Popup('The ballpark did not start. Run "npm start" once in its folder: it builds the page, and shows what is wrong.', 0, 'Brewers Ballpark', 48);
