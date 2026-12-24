// The WASI preview 1 calls the standard library imports for files, time, and
// randomness, over `Files`. The host answers any other import with ENOSYS.

import {
  CACHE_DIR,
  DATA_DIR,
  parent,
  type FileNode,
  type Files,
} from "./files";

const SUCCESS = 0;
const EBADF = 8;
const EEXIST = 20;
const EINVAL = 28;
const EISDIR = 31;
const ENOENT = 44;
const ENOTDIR = 54;
const ENOTEMPTY = 55;

const FILETYPE_CHARACTER_DEVICE = 2;
const FILETYPE_DIRECTORY = 3;
const FILETYPE_REGULAR_FILE = 4;

const O_CREAT = 1;
const O_DIRECTORY = 2;
const O_EXCL = 4;
const O_TRUNC = 8;
const FDFLAG_APPEND = 1;

/** The directories a module may use, as WASI preopens 3 and 4. */
export const PREOPENS = [DATA_DIR, CACHE_DIR];

type Handle =
  | { readonly kind: "dir"; readonly path: string; readonly preopen: boolean }
  | {
      readonly kind: "file";
      readonly node: FileNode;
      position: number;
      readonly append: boolean;
    };

type Import = (...args: never[]) => number | undefined;

function join(dir: string, relative: string): string {
  const parts = dir === "/" ? [] : dir.split("/").filter(Boolean);
  for (const part of relative.split("/")) {
    if (part === "..") {
      parts.pop();
    } else if (part !== "" && part !== ".") {
      parts.push(part);
    }
  }
  return `/${parts.join("/")}`;
}

/** The `wasi_snapshot_preview1` imports of one module instance. */
export function wasi(
  files: Files,
  memory: () => WebAssembly.Memory,
): Record<string, Import> {
  const handles = new Map<number, Handle>();
  PREOPENS.forEach((path, index) =>
    handles.set(3 + index, { kind: "dir", path, preopen: true }),
  );
  let nextFd = 3 + PREOPENS.length;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const output: Record<number, string> = { 1: "", 2: "" };

  const view = () => new DataView(memory().buffer);
  const bytes = () => new Uint8Array(memory().buffer);
  const pathAt = (dirFd: number, ptr: number, len: number): string | null => {
    const dir = handles.get(dirFd);
    return dir?.kind === "dir"
      ? join(dir.path, decoder.decode(bytes().subarray(ptr, ptr + len)))
      : null;
  };
  const fileAt = (fd: number) => {
    const handle = handles.get(fd);
    return handle?.kind === "file" ? handle : null;
  };
  const iovecs = (ptr: number, count: number): [number, number][] => {
    const v = view();
    return Array.from({ length: count }, (_, i) => [
      v.getUint32(ptr + i * 8, true),
      v.getUint32(ptr + i * 8 + 4, true),
    ]);
  };
  const filestat = (out: number, type: number, node?: FileNode) => {
    const v = view();
    bytes().fill(0, out, out + 64);
    v.setBigUint64(out + 8, BigInt(node?.ino ?? 0), true);
    v.setUint8(out + 16, type);
    v.setBigUint64(out + 24, 1n, true);
    v.setBigUint64(out + 32, BigInt(node?.size ?? 0), true);
    // In nanoseconds. A directory's time is not kept.
    v.setBigUint64(out + 48, BigInt(node?.modified ?? 0) * 1_000_000n, true);
  };
  const resize = (node: FileNode, size: number) => {
    if (size > node.data.length) {
      const data = new Uint8Array(Math.max(size, node.data.length * 2, 64));
      data.set(node.data.subarray(0, node.size));
      node.data = data;
    }
  };
  const children = (dir: string): [string, number, number][] => [
    ...[...files.dirs]
      .filter((path) => path !== "/" && parent(path) === dir)
      .map((path): [string, number, number] => [path, FILETYPE_DIRECTORY, 0]),
    ...[...files.nodes]
      .filter(([path]) => parent(path) === dir)
      .map(([path, node]): [string, number, number] => [
        path,
        FILETYPE_REGULAR_FILE,
        node.ino,
      ]),
  ];
  const zeroCounts = (count: number, size: number) => {
    view().setUint32(count, 0, true);
    view().setUint32(size, 0, true);
    return SUCCESS;
  };

  return {
    args_get: () => SUCCESS,
    args_sizes_get: zeroCounts,
    environ_get: () => SUCCESS,
    environ_sizes_get: zeroCounts,
    clock_time_get: (_id: number, _precision: bigint, out: number) => {
      const nanos = BigInt(
        Math.round((performance.timeOrigin + performance.now()) * 1e6),
      );
      view().setBigUint64(out, nanos, true);
      return SUCCESS;
    },
    random_get: (ptr: number, len: number) => {
      for (let at = 0; at < len; at += 65536) {
        crypto.getRandomValues(
          bytes().subarray(ptr + at, ptr + Math.min(len, at + 65536)),
        );
      }
      return SUCCESS;
    },
    fd_prestat_get: (fd: number, out: number) => {
      const handle = handles.get(fd);
      if (handle?.kind !== "dir" || !handle.preopen) {
        return EBADF;
      }
      view().setUint32(out, 0, true);
      view().setUint32(out + 4, encoder.encode(handle.path).length, true);
      return SUCCESS;
    },
    fd_prestat_dir_name: (fd: number, ptr: number, len: number) => {
      const handle = handles.get(fd);
      if (handle?.kind !== "dir" || !handle.preopen) {
        return EBADF;
      }
      bytes().set(encoder.encode(handle.path).subarray(0, len), ptr);
      return SUCCESS;
    },
    fd_fdstat_get: (fd: number, out: number) => {
      const handle = handles.get(fd);
      if (fd > 2 && handle === undefined) {
        return EBADF;
      }
      const v = view();
      const type =
        handle?.kind === "dir"
          ? FILETYPE_DIRECTORY
          : handle?.kind === "file"
            ? FILETYPE_REGULAR_FILE
            : FILETYPE_CHARACTER_DEVICE;
      v.setUint8(out, type);
      v.setUint16(
        out + 2,
        handle?.kind === "file" && handle.append ? FDFLAG_APPEND : 0,
        true,
      );
      v.setBigUint64(out + 8, 0xffffffffffffffffn, true);
      v.setBigUint64(out + 16, 0xffffffffffffffffn, true);
      return SUCCESS;
    },
    path_open: (
      dirFd: number,
      _dirFlags: number,
      ptr: number,
      len: number,
      openFlags: number,
      _rights: bigint,
      _inherited: bigint,
      fdFlags: number,
      outFd: number,
    ) => {
      const path = pathAt(dirFd, ptr, len);
      if (path === null) {
        return EBADF;
      }
      let handle: Handle;
      if (files.dirs.has(path)) {
        if (openFlags & (O_CREAT | O_TRUNC) && !(openFlags & O_DIRECTORY)) {
          return EISDIR;
        }
        handle = { kind: "dir", path, preopen: false };
      } else {
        if (openFlags & O_DIRECTORY) {
          return files.nodes.has(path) ? ENOTDIR : ENOENT;
        }
        let node = files.nodes.get(path);
        if (node !== undefined && openFlags & O_CREAT && openFlags & O_EXCL) {
          return EEXIST;
        }
        if (node === undefined) {
          if (!(openFlags & O_CREAT) || !files.dirs.has(parent(path))) {
            return ENOENT;
          }
          node = files.create(path);
        } else if (openFlags & O_TRUNC) {
          node.size = 0;
          files.written(node);
        }
        handle = {
          kind: "file",
          node,
          position: 0,
          append: Boolean(fdFlags & FDFLAG_APPEND),
        };
      }
      const fd = nextFd++;
      handles.set(fd, handle);
      view().setUint32(outFd, fd, true);
      return SUCCESS;
    },
    fd_read: (fd: number, iovs: number, count: number, outRead: number) => {
      const file = fileAt(fd);
      if (file === null) {
        return EBADF;
      }
      let total = 0;
      for (const [buf, len] of iovecs(iovs, count)) {
        const n = Math.max(0, Math.min(len, file.node.size - file.position));
        bytes().set(
          file.node.data.subarray(file.position, file.position + n),
          buf,
        );
        file.position += n;
        total += n;
        if (n < len) {
          break;
        }
      }
      view().setUint32(outRead, total, true);
      return SUCCESS;
    },
    fd_write: (fd: number, iovs: number, count: number, outWritten: number) => {
      let total = 0;
      if (fd === 1 || fd === 2) {
        for (const [buf, len] of iovecs(iovs, count)) {
          output[fd] += decoder.decode(bytes().subarray(buf, buf + len));
          total += len;
        }
        const lines = output[fd].split("\n");
        output[fd] = lines.pop() ?? "";
        for (const line of lines) {
          (fd === 1 ? console.log : console.error)(line);
        }
        view().setUint32(outWritten, total, true);
        return SUCCESS;
      }
      const file = fileAt(fd);
      if (file === null) {
        return EBADF;
      }
      for (const [buf, len] of iovecs(iovs, count)) {
        const at = file.append ? file.node.size : file.position;
        resize(file.node, at + len);
        file.node.data.set(bytes().subarray(buf, buf + len), at);
        file.node.size = Math.max(file.node.size, at + len);
        file.position = at + len;
        total += len;
      }
      files.written(file.node);
      view().setUint32(outWritten, total, true);
      return SUCCESS;
    },
    fd_seek: (
      fd: number,
      offset: bigint,
      whence: number,
      outPosition: number,
    ) => {
      const file = fileAt(fd);
      if (file === null) {
        return EBADF;
      }
      const base =
        whence === 0 ? 0 : whence === 1 ? file.position : file.node.size;
      file.position = base + Number(offset);
      view().setBigUint64(outPosition, BigInt(file.position), true);
      return SUCCESS;
    },
    fd_close: (fd: number) => (handles.delete(fd) ? SUCCESS : EBADF),
    fd_sync: (fd: number) => (handles.has(fd) ? SUCCESS : EBADF),
    fd_filestat_get: (fd: number, out: number) => {
      const handle = handles.get(fd);
      if (handle?.kind === "file") {
        filestat(out, FILETYPE_REGULAR_FILE, handle.node);
      } else if (handle?.kind === "dir") {
        filestat(out, FILETYPE_DIRECTORY);
      } else if (fd <= 2) {
        filestat(out, FILETYPE_CHARACTER_DEVICE);
      } else {
        return EBADF;
      }
      return SUCCESS;
    },
    fd_filestat_set_size: (fd: number, size: bigint) => {
      const file = fileAt(fd);
      if (file === null) {
        return EBADF;
      }
      const n = Number(size);
      resize(file.node, n);
      if (n > file.node.size) {
        file.node.data.fill(0, file.node.size, n);
      }
      file.node.size = n;
      files.written(file.node);
      return SUCCESS;
    },
    fd_readdir: (
      fd: number,
      buf: number,
      len: number,
      cookie: bigint,
      outUsed: number,
    ) => {
      const handle = handles.get(fd);
      if (handle?.kind !== "dir") {
        return EBADF;
      }
      let used = 0;
      const entries = children(handle.path);
      // A full buffer tells the caller to ask again from the last cookie it read.
      for (let at = Number(cookie); at < entries.length && used < len; at++) {
        const [path, type, ino] = entries[at];
        const name = encoder.encode(path.slice(path.lastIndexOf("/") + 1));
        const entry = new Uint8Array(24 + name.length);
        const v = new DataView(entry.buffer);
        v.setBigUint64(0, BigInt(at + 1), true);
        v.setBigUint64(8, BigInt(ino), true);
        v.setUint32(16, name.length, true);
        v.setUint8(20, type);
        entry.set(name, 24);
        const n = Math.min(entry.length, len - used);
        bytes().set(entry.subarray(0, n), buf + used);
        used += n;
      }
      view().setUint32(outUsed, used, true);
      return SUCCESS;
    },
    path_filestat_get: (
      dirFd: number,
      _flags: number,
      ptr: number,
      len: number,
      out: number,
    ) => {
      const path = pathAt(dirFd, ptr, len);
      if (path === null) {
        return EBADF;
      }
      const node = files.nodes.get(path);
      if (files.dirs.has(path)) {
        filestat(out, FILETYPE_DIRECTORY);
      } else if (node !== undefined) {
        filestat(out, FILETYPE_REGULAR_FILE, node);
      } else {
        return ENOENT;
      }
      return SUCCESS;
    },
    path_create_directory: (dirFd: number, ptr: number, len: number) => {
      const path = pathAt(dirFd, ptr, len);
      if (path === null) {
        return EBADF;
      }
      if (files.dirs.has(path) || files.nodes.has(path)) {
        return EEXIST;
      }
      if (!files.dirs.has(parent(path))) {
        return ENOENT;
      }
      files.dirs.add(path);
      return SUCCESS;
    },
    path_rename: (
      fromFd: number,
      fromPtr: number,
      fromLen: number,
      toFd: number,
      toPtr: number,
      toLen: number,
    ) => {
      const from = pathAt(fromFd, fromPtr, fromLen);
      const to = pathAt(toFd, toPtr, toLen);
      if (from === null || to === null) {
        return EBADF;
      }
      const node = files.nodes.get(from);
      if (node === undefined && !files.dirs.has(from)) {
        return ENOENT;
      }
      if (from === to) {
        return SUCCESS;
      }
      if (!files.dirs.has(parent(to))) {
        return ENOENT;
      }
      if (node === undefined) {
        if (to.startsWith(`${from}/`)) {
          return EINVAL;
        }
        if (files.nodes.has(to) || children(to).length > 0) {
          return files.nodes.has(to) ? ENOTDIR : ENOTEMPTY;
        }
        const moved = (path: string) => to + path.slice(from.length);
        for (const dir of [...files.dirs].filter(
          (d) => d === from || d.startsWith(`${from}/`),
        )) {
          files.dirs.delete(dir);
          files.dirs.add(moved(dir));
        }
        for (const [path, inside] of [...files.nodes].filter(([p]) =>
          p.startsWith(`${from}/`),
        )) {
          files.nodes.delete(path);
          files.removed(path);
          files.nodes.set(moved(path), inside);
          files.changed(inside);
        }
        return SUCCESS;
      }
      if (files.dirs.has(to)) {
        return EISDIR;
      }
      files.nodes.delete(from);
      files.removed(from);
      files.nodes.set(to, node);
      files.changed(node);
      return SUCCESS;
    },
    path_remove_directory: (dirFd: number, ptr: number, len: number) => {
      const path = pathAt(dirFd, ptr, len);
      if (path === null) {
        return EBADF;
      }
      if (!files.dirs.has(path)) {
        return files.nodes.has(path) ? ENOTDIR : ENOENT;
      }
      if (children(path).length > 0) {
        return ENOTEMPTY;
      }
      files.dirs.delete(path);
      return SUCCESS;
    },
    path_unlink_file: (dirFd: number, ptr: number, len: number) => {
      const path = pathAt(dirFd, ptr, len);
      if (path === null) {
        return EBADF;
      }
      if (files.dirs.has(path)) {
        return EISDIR;
      }
      if (!files.nodes.delete(path)) {
        return ENOENT;
      }
      files.removed(path);
      return SUCCESS;
    },
    proc_exit: (code: number) => {
      throw new Error(`the module exited with status ${code}`);
    },
  };
}
