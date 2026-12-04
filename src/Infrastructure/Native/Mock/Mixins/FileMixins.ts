import type { FileDropPosition } from "@/Application/Ports/Interfaces/FileDropPosition";
import type { FileDropListener } from "@/Application/Ports/Types/FileDropListener";
import type { MockNativeBridge } from "../Models/MockNativeBridge";

export const fileMockMethods = {
  listenForFileDrops(this: MockNativeBridge, listener: FileDropListener): Promise<() => void>
  {
    this.fileDropListeners.add(listener);

    return Promise.resolve(() => this.fileDropListeners.delete(listener));
  },
  emitFileDrop(this: MockNativeBridge, paths: readonly string[], position: FileDropPosition = { x: 0, y: 0 }): void
  {
    for (const listener of this.fileDropListeners) {
      listener({ type: "drop", paths, position });
    }
  },
  putFile(this: MockNativeBridge, path: string, content: string): void
  {
    this.files = { ...this.files, [path]: content };
  },
  removeFile(this: MockNativeBridge, path: string): void
  {
    delete this.files[path];
    delete this.projectFiles[path];
    delete this.projectFingerprints[path];
  },
  readFile(this: MockNativeBridge, path: string): string | undefined
  {
    return this.files[path];
  },
  readBinaryFile(this: MockNativeBridge, path: string): Uint8Array | undefined
  {
    return this.binaryFiles[path]?.slice();
  },
  dumpFiles(this: MockNativeBridge): Readonly<Record<string, string>>
  {
    return { ...this.files };
  },
};
