import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'


export const KIRO_OIDC_CLIENT_CONFIG = {
  clientName: 'kiro-oauth-client',
  clientType: 'public',
  scopes: [
    'codewhisperer:completions',
    'codewhisperer:analysis',
    'codewhisperer:conversations'
  ],
  grantTypes: [
    'urn:ietf:params:oauth:grant-type:device_code',
    'refresh_token'
  ],
  issuerUrl: 'https://identitycenter.amazonaws.com/ssoins-722374e8c3c8e6c6'
}

export const KIRO_DEFAULT_REGION = 'us-east-1'
export const KIRO_AUTH_SERVICE = 'https://prod.us-east-1.auth.desktop.kiro.dev'

export const KIRO_DEFAULT_PROFILE_ARNS: Record<string, string> = {
  'builder-id': 'arn:aws:codewhisperer:us-east-1:638616132270:profile/AAAACCCCXXXX',
  social: 'arn:aws:codewhisperer:us-east-1:699475941385:profile/EHGA3GRVQMUK'
}

export interface KiroModelItem {
  id: string
  label: string
  contextWindow?: number
}

export interface KiroAuthResult {
  accessToken: string
  refreshToken?: string
  expiresIn?: number
  profileArn?: string
  clientId?: string
  clientSecret?: string
  region?: string
  authMethod?: string
  startUrl?: string
  models?: KiroModelItem[]
}


export function buildKiroFingerprintHeaders(seed?: string): Record<string, string> {
  const machineId = createHash('sha256').update(seed || 'kiro-anonymous').digest('hex')
  const userAgent = `aws-sdk-js/1.0.0 ua/2.1 os/windows#10.0.26200 lang/js md/nodejs#22.21.1 api/codewhispererruntime#1.0.0 m/N,E KiroIDE-0.10.32-${machineId}`
  const amzUserAgent = `aws-sdk-js/1.0.0 KiroIDE-0.10.32-${machineId}`

  return {
    'User-Agent': userAgent,
    'x-amz-user-agent': amzUserAgent,
    'x-amzn-kiro-agent-mode': 'vibe',
    'x-amzn-codewhisperer-optout': 'true',
    'amz-sdk-request': 'attempt=1; max=1',
    Accept: 'application/json'
  }
}


export async function startKiroDeviceAuth(options?: { region?: string; startUrl?: string }): Promise<{
  deviceCode: string
  userCode: string
  verificationUri: string
  verificationUriComplete?: string
  expiresIn: number
  interval: number
  clientId: string
  clientSecret: string
  region: string
  startUrl: string
}> {
  const region = (options?.region?.trim() || KIRO_DEFAULT_REGION)
  const startUrl = (options?.startUrl?.trim() || 'https://view.awsapps.com/start')

  
  const registerUrl = `https://oidc.${region}.amazonaws.com/client/register`
  const registerRes = await fetch(registerUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify(KIRO_OIDC_CLIENT_CONFIG)
  })

  if (!registerRes.ok) {
    const errText = await registerRes.text().catch(() => registerRes.statusText)
    throw new Error(`Ошибка регистрации AWS OIDC клиента: ${errText}`)
  }

  const clientInfo = (await registerRes.json()) as {
    clientId: string
    clientSecret: string
  }

  
  const deviceAuthUrl = `https://oidc.${region}.amazonaws.com/device_authorization`
  const deviceRes = await fetch(deviceAuthUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify({
      clientId: clientInfo.clientId,
      clientSecret: clientInfo.clientSecret,
      startUrl
    })
  })

  if (!deviceRes.ok) {
    const errText = await deviceRes.text().catch(() => deviceRes.statusText)
    throw new Error(`Ошибка запуска Device Authorization: ${errText}`)
  }

  const deviceData = (await deviceRes.json()) as {
    deviceCode: string
    userCode: string
    verificationUri: string
    verificationUriComplete?: string
    expiresIn: number
    interval?: number
  }

  return {
    deviceCode: deviceData.deviceCode,
    userCode: deviceData.userCode,
    verificationUri: deviceData.verificationUri,
    verificationUriComplete: deviceData.verificationUriComplete,
    expiresIn: deviceData.expiresIn || 600,
    interval: deviceData.interval || 5,
    clientId: clientInfo.clientId,
    clientSecret: clientInfo.clientSecret,
    region,
    startUrl
  }
}


export async function pollKiroDeviceToken(payload: {
  clientId: string
  clientSecret: string
  deviceCode: string
  region?: string
  startUrl?: string
}): Promise<{
  success: boolean
  pending?: boolean
  error?: string
  data?: KiroAuthResult
}> {
  const region = payload.region || KIRO_DEFAULT_REGION
  const tokenUrl = `https://oidc.${region}.amazonaws.com/token`

  const res = await fetch(tokenUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify({
      clientId: payload.clientId,
      clientSecret: payload.clientSecret,
      deviceCode: payload.deviceCode,
      grantType: 'urn:ietf:params:oauth:grant-type:device_code'
    })
  })

  const data = (await res.json().catch(() => ({}))) as {
    accessToken?: string
    refreshToken?: string
    expiresIn?: number
    profileArn?: string
    error?: string
    error_description?: string
    message?: string
  }

  if (data.accessToken) {
    let profileArn = data.profileArn
    if (!profileArn) {
      profileArn = await listAvailableProfileArn(data.accessToken, region).catch(() => undefined)
    }
    if (!profileArn) {
      profileArn = payload.startUrl ? undefined : KIRO_DEFAULT_PROFILE_ARNS['builder-id']
    }

    
    const models = await fetchKiroAvailableModels(data.accessToken, profileArn, region).catch(() => [])

    return {
      success: true,
      data: {
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
        expiresIn: data.expiresIn,
        profileArn,
        clientId: payload.clientId,
        clientSecret: payload.clientSecret,
        region,
        authMethod: payload.startUrl ? 'idc' : 'builder-id',
        startUrl: payload.startUrl,
        models
      }
    }
  }

  if (data.error === 'authorization_pending' || data.error === 'slow_down') {
    return { success: false, pending: true }
  }

  return {
    success: false,
    error: data.error_description || data.error || data.message || 'Ошибка авторизации'
  }
}


export async function refreshKiroToken(
  refreshToken: string,
  providerData?: {
    clientId?: string
    clientSecret?: string
    region?: string
    authMethod?: string
    profileArn?: string
  },
  signal?: AbortSignal
): Promise<{
  accessToken: string
  refreshToken: string
  expiresIn: number
  profileArn?: string
}> {
  if (!refreshToken) {
    throw new Error('Отсутствует refresh token')
  }

  const clientId = providerData?.clientId
  const clientSecret = providerData?.clientSecret
  const region = providerData?.region || KIRO_DEFAULT_REGION

  
  if (clientId && clientSecret) {
    const tokenUrl = `https://oidc.${region}.amazonaws.com/token`
    const res = await fetch(tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({
        clientId,
        clientSecret,
        refreshToken,
        grantType: 'refresh_token'
      }),
      signal
    })

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText)
      throw new Error(`Ошибка обновления токена AWS SSO: ${errText}`)
    }

    const json = (await res.json()) as {
      accessToken?: string
      refreshToken?: string
      expiresIn?: number
      profileArn?: string
    }

    if (!json.accessToken) {
      throw new Error('Сервер не вернул accessToken')
    }

    return {
      accessToken: json.accessToken,
      refreshToken: json.refreshToken || refreshToken,
      expiresIn: json.expiresIn || 3600,
      profileArn: json.profileArn || providerData?.profileArn
    }
  }

  
  const res = await fetch(`${KIRO_AUTH_SERVICE}/refreshToken`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify({ refreshToken }),
    signal
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText)
    throw new Error(`Ошибка обновления Kiro токена: ${errText}`)
  }

  const json = (await res.json()) as {
    accessToken?: string
    refreshToken?: string
    expiresIn?: number
    profileArn?: string
  }

  if (!json.accessToken) {
    throw new Error('Сервер не вернул accessToken')
  }

  return {
    accessToken: json.accessToken,
    refreshToken: json.refreshToken || refreshToken,
    expiresIn: json.expiresIn || 3600,
    profileArn: json.profileArn || providerData?.profileArn
  }
}


export async function autoImportKiroToken(): Promise<{
  found: boolean
  error?: string
  data?: KiroAuthResult
}> {
  try {
    const cachePath = join(homedir(), '.aws/sso/cache')
    let files: string[] = []
    try {
      files = await readdir(cachePath)
    } catch {
      return {
        found: false,
        error: 'Кэш AWS SSO не найден. Сначала войдите в Kiro IDE.'
      }
    }

    let refreshToken: string | null = null
    let tokenData: Record<string, unknown> | null = null

    
    if (files.includes('kiro-auth-token.json')) {
      try {
        const content = await readFile(join(cachePath, 'kiro-auth-token.json'), 'utf-8')
        const parsed = JSON.parse(content) as { refreshToken?: string }
        if (parsed.refreshToken && parsed.refreshToken.startsWith('aorAAAAAG')) {
          refreshToken = parsed.refreshToken
          tokenData = parsed as Record<string, unknown>
        }
      } catch {}
    }

    
    if (!refreshToken) {
      for (const file of files) {
        if (!file.endsWith('.json')) continue
        try {
          const content = await readFile(join(cachePath, file), 'utf-8')
          const parsed = JSON.parse(content) as { refreshToken?: string }
          if (parsed.refreshToken && parsed.refreshToken.startsWith('aorAAAAAG')) {
            refreshToken = parsed.refreshToken
            tokenData = parsed as Record<string, unknown>
            break
          }
        } catch {}
      }
    }

    if (!refreshToken) {
      return {
        found: false,
        error: 'Токен Kiro не найден в кэше AWS SSO. Проверьте авторизацию в Kiro IDE.'
      }
    }

    let clientId: string | undefined
    let clientSecret: string | undefined
    const region = (tokenData?.region as string) || KIRO_DEFAULT_REGION
    const authMethod = (tokenData?.authMethod as string) || 'imported'

    if (tokenData?.clientIdHash) {
      const clientFile = `${tokenData.clientIdHash}.json`
      try {
        const clientContent = await readFile(join(cachePath, clientFile), 'utf-8')
        const clientData = JSON.parse(clientContent) as { clientId?: string; clientSecret?: string }
        clientId = clientData.clientId
        clientSecret = clientData.clientSecret
      } catch {}
    }

    
    let profileArn: string | undefined
    const kiroProfilePaths = [
      join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'Kiro', 'User', 'globalStorage', 'kiro.kiroagent', 'profile.json'),
      join(homedir(), '.config', 'Kiro', 'User', 'globalStorage', 'kiro.kiroagent', 'profile.json'),
      join(homedir(), 'Library', 'Application Support', 'Kiro', 'User', 'globalStorage', 'kiro.kiroagent', 'profile.json')
    ]

    for (const p of kiroProfilePaths) {
      try {
        const content = await readFile(p, 'utf-8')
        const parsed = JSON.parse(content) as { arn?: string }
        if (parsed.arn) {
          profileArn = parsed.arn.replace(/arn:aws:codewhisperer:[^:]+:/, 'arn:aws:codewhisperer:us-east-1:')
          break
        }
      } catch {}
    }

    
    const refreshed = await refreshKiroToken(refreshToken, {
      clientId,
      clientSecret,
      region,
      authMethod,
      profileArn
    })

    const finalProfileArn = refreshed.profileArn || profileArn || KIRO_DEFAULT_PROFILE_ARNS['builder-id']
    const models = await fetchKiroAvailableModels(refreshed.accessToken, finalProfileArn, region).catch(() => [])

    return {
      found: true,
      data: {
        accessToken: refreshed.accessToken,
        refreshToken: refreshed.refreshToken,
        expiresIn: refreshed.expiresIn,
        profileArn: finalProfileArn,
        clientId,
        clientSecret,
        region,
        authMethod,
        models
      }
    }
  } catch (e) {
    return {
      found: false,
      error: e instanceof Error ? e.message : String(e)
    }
  }
}


export async function importKiroRefreshToken(
  refreshToken: string,
  providerData?: {
    clientId?: string
    clientSecret?: string
    region?: string
    authMethod?: string
    profileArn?: string
  }
): Promise<KiroAuthResult> {
  const cleanToken = refreshToken.trim()
  if (!cleanToken) {
    throw new Error('Refresh token не указан')
  }

  const refreshed = await refreshKiroToken(cleanToken, providerData)
  const region = providerData?.region || KIRO_DEFAULT_REGION
  const profileArn = refreshed.profileArn || providerData?.profileArn || KIRO_DEFAULT_PROFILE_ARNS['builder-id']
  const models = await fetchKiroAvailableModels(refreshed.accessToken, profileArn, region).catch(() => [])

  return {
    accessToken: refreshed.accessToken,
    refreshToken: refreshed.refreshToken,
    expiresIn: refreshed.expiresIn,
    profileArn,
    clientId: providerData?.clientId,
    clientSecret: providerData?.clientSecret,
    region,
    authMethod: providerData?.authMethod || 'import',
    models
  }
}


async function listAvailableProfileArn(accessToken: string, region = KIRO_DEFAULT_REGION): Promise<string | undefined> {
  const endpoint = `https://codewhisperer.${region}.amazonaws.com`
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-amz-json-1.0',
      'x-amz-target': 'AmazonCodeWhispererService.ListAvailableProfiles',
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json'
    },
    body: JSON.stringify({ maxResults: 10 })
  })

  if (!res.ok) return undefined
  const data = (await res.json().catch(() => ({}))) as {
    profiles?: Array<{ arn?: string; profileArn?: string }>
  }
  const profiles = Array.isArray(data?.profiles) ? data.profiles : []
  const arnOf = (p: { arn?: string; profileArn?: string }): string | undefined => p?.arn || p?.profileArn
  const match = profiles.find((p) => arnOf(p)?.split(':')[3] === region) || profiles[0]
  return match ? arnOf(match) : undefined
}


export async function fetchKiroAvailableModels(
  accessToken: string,
  profileArn = '',
  region = KIRO_DEFAULT_REGION,
  isApiKey = false,
  signal?: AbortSignal
): Promise<KiroModelItem[]> {
  if (!accessToken) return []

  const isPlaceholderArn = !profileArn || profileArn.includes('AAAACCCCXXXX') || profileArn.includes('EHGA3GRVQMUK')
  const validProfileArn = isPlaceholderArn ? '' : profileArn

  const params = new URLSearchParams()
  params.set('origin', 'AI_EDITOR')
  if (validProfileArn) {
    params.set('profileArn', validProfileArn)
  }

  const url = `https://q.${region}.amazonaws.com/ListAvailableModels?${params.toString()}`
  const headers: Record<string, string> = {
    ...buildKiroFingerprintHeaders(accessToken),
    Authorization: `Bearer ${accessToken}`
  }
  if (isApiKey) {
    headers['TokenType'] = 'API_KEY'
  }

  const res = await fetch(url, {
    method: 'GET',
    headers,
    signal
  })

  if (!res.ok) {
    
    const cwUrl = `https://codewhisperer.${region}.amazonaws.com`
    const cwRes = await fetch(cwUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-amz-json-1.0',
        'x-amz-target': 'AmazonCodeWhispererService.ListAvailableModels',
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
        ...buildKiroFingerprintHeaders(accessToken)
      },
      body: JSON.stringify({
        origin: 'AI_EDITOR',
        ...(validProfileArn ? { profileArn: validProfileArn } : {})
      }),
      signal
    })

    if (!cwRes.ok) {
      const errText = await cwRes.text().catch(() => cwRes.statusText)
      throw new Error(`ListAvailableModels error (${cwRes.status}): ${errText}`)
    }

    const cwData = (await cwRes.json().catch(() => ({}))) as {
      models?: Array<{
        modelId?: string
        modelName?: string
        description?: string
        tokenLimits?: { maxInputTokens?: number }
      }>
    }

    return (cwData.models || [])
      .filter((m) => Boolean(m.modelId))
      .map((m) => ({
        id: m.modelId!,
        label: m.modelName || m.modelId!,
        contextWindow: m.tokenLimits?.maxInputTokens
      }))
  }

  const data = (await res.json().catch(() => ({}))) as {
    models?: Array<{
      modelId?: string
      modelName?: string
      description?: string
      tokenLimits?: { maxInputTokens?: number }
    }>
  }

  const result: KiroModelItem[] = (data.models || [])
    .filter((m) => Boolean(m.modelId))
    .map((m) => ({
      id: m.modelId!,
      label: m.modelName || m.modelId!,
      contextWindow: m.tokenLimits?.maxInputTokens
    }))

  return result
}
