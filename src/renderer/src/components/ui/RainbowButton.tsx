import type { ButtonHTMLAttributes } from 'react'
import { KeyRound } from '../icons/lucide'
import './RainbowButton.css'

export interface RainbowButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {}

export function RainbowButton({
  children,
  className = '',
  type = 'button',
  ...props
}: RainbowButtonProps): JSX.Element {
  return (
    <button
      type={type}
      className={`rainbow-button${className ? ` ${className}` : ''}`}
      {...props}
    >
      <span className="rainbow-button__content">{children}</span>
    </button>
  )
}

export function GoogleIcon({ size = 17 }: { size?: number }): JSX.Element {
  return <KeyRound size={size} strokeWidth={1.8} />
}
