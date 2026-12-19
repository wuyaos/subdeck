import { z } from 'zod';

export const ProxyProtocolSchema = z.enum([
  'vless',
  'vmess',
  'trojan',
  'ss',
  'hysteria2',
  'tuic',
  'wireguard',
  'socks5',
  'http',
  'anytls',
]);
export type ProxyProtocol = z.infer<typeof ProxyProtocolSchema>;

export const TransportSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('tcp') }),
  z.object({
    type: z.literal('ws'),
    path: z.string().optional(),
    headers: z.record(z.string()).optional(),
    maxEarlyData: z.number().int().optional(),
    earlyDataHeaderName: z.string().optional(),
  }),
  z.object({
    type: z.literal('grpc'),
    serviceName: z.string(),
  }),
  z.object({
    type: z.literal('http'),
    host: z.array(z.string()).optional(),
    path: z.string().optional(),
    method: z.string().optional(),
    headers: z.record(z.string()).optional(),
  }),
  z.object({
    type: z.literal('httpupgrade'),
    host: z.string().optional(),
    path: z.string().optional(),
    headers: z.record(z.string()).optional(),
  }),
  z.object({
    type: z.literal('xhttp'),
    host: z.string().optional(),
    path: z.string().optional(),
    mode: z.enum(['auto', 'packet-up', 'stream-up', 'stream-one']).optional(),
    extra: z.record(z.unknown()).optional(),
  }),
]);
export type TransportConfig = z.infer<typeof TransportSchema>;

export const TlsSchema = z.object({
  enabled: z.boolean(),
  serverName: z.string().optional(),
  alpn: z.array(z.string()).optional(),
  fingerprint: z.string().optional(),
  certFingerprint: z.string().optional(),
  skipCertVerify: z.boolean().optional(),
  reality: z
    .object({
      publicKey: z.string(),
      shortId: z.string().optional(),
    })
    .optional(),
});
export type TlsConfig = z.infer<typeof TlsSchema>;

export const ProxyNodeBaseSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  protocol: ProxyProtocolSchema,
  server: z.string().min(1),
  port: z.number().int().min(1).max(65535),
  udp: z.boolean().optional(),
  tfo: z.boolean().optional(),
  tls: TlsSchema.optional(),
  transport: TransportSchema.optional(),
  uuid: z.string().optional(),
  flow: z.string().optional(),
  encryption: z.string().optional(),
  alterId: z.number().int().optional(),
  cipher: z.string().optional(),
  password: z.string().optional(),
  username: z.string().optional(),
  plugin: z.string().optional(),
  pluginOpts: z.record(z.unknown()).optional(),
  obfs: z
    .object({
      type: z.string(),
      password: z.string().optional(),
    })
    .optional(),
  upMbps: z.number().optional(),
  downMbps: z.number().optional(),
  ports: z.string().optional(),
  hopInterval: z.number().int().positive().optional(),
  congestionControl: z.enum(['cubic', 'new_reno', 'bbr']).optional(),
  udpRelayMode: z.enum(['native', 'quic']).optional(),
  wg: z
    .object({
      privateKey: z.string(),
      publicKey: z.string(),
      preSharedKey: z.string().optional(),
      ip: z.string(),
      ipv6: z.string().optional(),
      reserved: z.array(z.number().int()).length(3).optional(),
      mtu: z.number().int().optional(),
    })
    .optional(),
  meta: z
    .object({
      sourceId: z.string(),
      sourceName: z.string(),
      prefixTag: z.string().optional(),
      isManual: z.boolean(),
      detectedRegion: z.string().optional(),
      detectedMultiplier: z.number().optional(),
      chainRole: z.enum(['normal', 'relay', 'landing']).optional(),
    })
    .optional(),
});

export const ProxyNodeSchema = ProxyNodeBaseSchema;
export type ProxyNode = z.infer<typeof ProxyNodeSchema>;
