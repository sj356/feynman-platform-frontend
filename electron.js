// electron.js —— Electron 主进程（Main Process）
// 职责：创建并管理桌面窗口、处理应用生命周期；React 界面运行在渲染进程中。
// 注意：本项目 package.json 为 "type": "module"，主进程使用 ESM 写法。
import { app, BrowserWindow, Menu, dialog } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let winRef = null;

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    webPreferences: {
      nodeIntegration: false, // 关闭 Node 集成，更安全
      contextIsolation: true, // 开启上下文隔离
    },
  });

  // 开发环境：加载 Vite 开发服务器；生产环境：加载打包后的 dist/index.html
  const startUrl =
    process.env.ELECTRON_START_URL ||
    `file://${path.join(__dirname, './dist/index.html')}`;
  win.loadURL(startUrl);

  // 开发模式下自动打开开发者工具
  if (process.env.ELECTRON_START_URL) {
    win.webContents.openDevTools();
  }

  winRef = win;
}

// 挑战项：原生顶部菜单栏（文件 → 退出；帮助 → 关于）
function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [{ role: 'about' }, { role: 'quit' }],
          },
        ]
      : []),
    {
      label: '文件',
      submenu: [isMac ? { role: 'close' } : { role: 'quit', label: '退出' }],
    },
    {
      label: '帮助',
      submenu: [
        {
          label: '关于',
          click: () => {
            dialog.showMessageBox(winRef, {
              type: 'info',
              title: '关于',
              message: '费曼学习平台',
              detail: '基于 AI 的个性化学习平台 · Electron 桌面端',
            });
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(() => {
  createWindow();
  buildMenu();

  app.on('activate', () => {
    // macOS 点击 Dock 图标且没有窗口时，重新创建窗口
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  // macOS 除外：关闭所有窗口后通常保持驻留
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
