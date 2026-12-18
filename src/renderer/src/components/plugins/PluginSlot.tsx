import React from 'react'
import { usePlugins } from '../../state/PluginContext'
import { PluginViewContainer } from './PluginViewContainer'
import type { PluginViewLocation } from '../../../../shared/pluginTypes'

interface PluginSlotProps {
  location: PluginViewLocation
  minimal?: boolean
  className?: string
  style?: React.CSSProperties
}

export const PluginSlot: React.FC<PluginSlotProps> = ({
  location,
  minimal = false,
  className,
  style
}) => {
  const { activePluginViewsByLocation } = usePlugins()
  const pluginViews = activePluginViewsByLocation?.[location] || []

  if (pluginViews.length === 0) return null

  return (
    <div
      className={`plugin-slot plugin-slot--${location} ${className || ''}`}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, ...style }}
    >
      {pluginViews.map((pv) => (
        <PluginViewContainer
          key={pv.pluginId + pv.view.id}
          pluginPath={pv.pluginPath}
          entryFile={pv.view.entry || 'ui.html'}
          title={pv.view.title}
          minimal={minimal}
        />
      ))}
    </div>
  )
}
