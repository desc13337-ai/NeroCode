import { ipcMain, type IpcMainInvokeEvent } from "electron";

export function handleIpc(
  channel: string,
  
  handler: (event: IpcMainInvokeEvent, ...args: any[]) => any
): void {
  ipcMain.removeHandler(channel);
  ipcMain.handle(channel, handler);
}
