import {
  FileCode,
  FolderCheck,
  FolderCog,
  FolderLock,
  FolderOpen,
  FolderSearch2,
  MessageCircle,
} from "./lucide";

export type AppIconProps = { size?: number | string; className?: string };

export function WorkspaceFolderIcon({ size = 20, className }: AppIconProps): JSX.Element {
  return <FolderOpen size={size} className={className} strokeWidth={1.9} />;
}
export function PrivateRepositoryIcon({ size = 20, className }: AppIconProps): JSX.Element {
  return <FolderLock size={size} className={className} strokeWidth={1.9} />;
}
export function ComputerAccessIcon({ size = 20, className }: AppIconProps): JSX.Element {
  return <FolderSearch2 size={size} className={className} strokeWidth={1.9} />;
}
export function HighAccessIcon({ size = 20, className }: AppIconProps): JSX.Element {
  return <FolderCog size={size} className={className} strokeWidth={1.9} />;
}
export function NormalAccessIcon({ size = 20, className }: AppIconProps): JSX.Element {
  return <FolderCheck size={size} className={className} strokeWidth={1.9} />;
}
export function ChangesCodeIcon({ size = 19, className }: AppIconProps): JSX.Element {
  return <FileCode size={size} className={className} strokeWidth={1.9} />;
}
export function SessionChatIcon({ size = 20, className }: AppIconProps): JSX.Element {
  return <MessageCircle size={size} className={className} strokeWidth={1.9} />;
}
