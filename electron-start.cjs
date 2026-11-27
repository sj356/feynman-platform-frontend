// electron-start.cjs —— Electron 启动器（Windows 兼容）
// 直接通过 electron 二进制全路径 spawn，绕过 .cmd shim 与 cross-env 的非 shell 解析问题，
// 同时在这里注入 ELECTRON_START_URL，避免依赖跨平台环境变量工具。
const { spawn } = require('child_process');
const electron = require('electron'); // 该导出值即为 electron 可执行文件全路径

const startUrl = process.env.ELECTRON_START_URL || 'http://127.0.0.1:5173/';
const child = spawn(electron, ['.'], {
  stdio: 'inherit',
  windowsHide: false,
  env: { ...process.env, ELECTRON_START_URL: startUrl },
});

child.on('close', (code, signal) => {
  if (code === null) {
    console.error('electron exited with signal', signal);
    process.exit(1);
  }
  process.exit(code);
});

['SIGINT', 'SIGTERM', 'SIGUSR2'].forEach((sig) => {
  process.on(sig, () => child.kill(sig));
});
