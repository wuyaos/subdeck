import { describe, expect, it } from 'vitest';
import {
  detectTargetFromUserAgent,
  encodeBase64Utf8,
  encodeProxyUri,
  normalizeTargetAlias,
  parseProxyUri,
  parseSubscription,
  parseSubscriptionName,
  parseUpdateIntervalHeader,
  parseUserinfoHeader,
} from '../src/index';

describe('Parsers: 9 Protocols, Roundtrip, Userinfo & UA Detection', () => {
  it('parses and roundtrips all 9 URI protocols', () => {
    const uris = [
      'vless://11111111-1111-1111-1111-111111111111@vless.example.com:443?encryption=none&flow=xtls-rprx-vision&type=tcp&security=reality&sni=www.apple.com&fp=chrome&pbk=PUBKEY123&sid=ab12#US%20Vision',
      'vless://22222222-2222-2222-2222-222222222222@xhttp.example.com:443?encryption=none&type=xhttp&host=cdn.example.com&path=%2Fxhttp&mode=packet-up&security=tls&sni=cdn.example.com#JP%20XHTTP',
      `vmess://${encodeBase64Utf8(JSON.stringify({ v: '2', ps: 'SG VMess', add: 'vmess.example.com', port: '443', id: '33333333-3333-3333-3333-333333333333', aid: '0', scy: 'auto', net: 'ws', path: '/ws', host: 'ws.example.com', tls: 'tls', sni: 'ws.example.com' }))}`,
      'trojan://pass123@trojan.example.com:443?type=grpc&serviceName=grpcSvc&security=tls&sni=trojan.example.com#HK%20Trojan',
      `ss://${encodeBase64Utf8('aes-256-gcm:sspass')}@ss.example.com:8388/?plugin=${encodeURIComponent('obfs-local;obfs=http;obfs-host=bing.com')}#HK%20SS`,
      'ss://2022-blake3-aes-128-gcm:k6s5d4f3g2h1j0k9@ss2022.example.com:9000#JP%20SS2022',
      'hysteria2://hy2pass@hy2.example.com:443?obfs=salamander&obfs-password=obfspass&upmbps=50&downmbps=200&mport=20000-30000&sni=hy2.example.com&insecure=1#TW%20Hy2',
      'tuic://44444444-4444-4444-4444-444444444444:tuicpass@tuic.example.com:8443?congestion_control=bbr&udp_relay_mode=quic&sni=tuic.example.com&alpn=h3#SG%20TUIC',
      'wireguard://privKey123@wg.example.com:51820?publickey=pubKey456&presharedkey=psk789&address=10.0.0.2/32,fd00::2/128&reserved=1,2,3&mtu=1280#US%20WG',
      'socks5://suser:spass@socks.example.com:1080#Direct%20Socks',
      'http://huser:hpass@http.example.com:8080#Direct%20HTTP',
      'anytls://ab07c0a4-2059-4770-8e13-629db95f29b5@anytls.example.com:9101?sni=mobile.yangkeduo.com&alpn=h2%2Chttp%2F1.1&insecure=1&fp=chrome&udp=1#HK%20AnyTLS',
    ];

    const parsed = parseSubscription(uris.join('\n'), {
      sourceId: 'src-1',
      sourceName: 'TestSource',
      isManual: false,
    });

    expect(parsed.format).toBe('uri-list');
    expect(parsed.warnings).toHaveLength(0);
    expect(parsed.nodes).toHaveLength(12);

    // Check AnyTLS details
    expect(parsed.nodes[11]?.protocol).toBe('anytls');
    expect(parsed.nodes[11]?.password).toBe('ab07c0a4-2059-4770-8e13-629db95f29b5');
    expect(parsed.nodes[11]?.tls?.serverName).toBe('mobile.yangkeduo.com');
    expect(parsed.nodes[11]?.tls?.skipCertVerify).toBe(true);
    expect(parsed.nodes[11]?.tls?.fingerprint).toBe('chrome');
    expect(parsed.nodes[11]?.udp).toBe(true);

    // Check Reality, XHTTP, SS2022, Hy2, TUIC, WG details
    expect(parsed.nodes[0]?.tls?.reality?.publicKey).toBe('PUBKEY123');
    expect(parsed.nodes[0]?.flow).toBe('xtls-rprx-vision');
    expect(parsed.nodes[1]?.transport).toMatchObject({
      type: 'xhttp',
      mode: 'packet-up',
      path: '/xhttp',
    });
    expect(parsed.nodes[5]?.cipher).toBe('2022-blake3-aes-128-gcm');
    expect(parsed.nodes[6]?.obfs).toEqual({ type: 'salamander', password: 'obfspass' });
    expect(parsed.nodes[6]?.ports).toBe('20000-30000');
    expect(parsed.nodes[7]?.congestionControl).toBe('bbr');
    expect(parsed.nodes[8]?.wg?.reserved).toEqual([1, 2, 3]);

    // Roundtrip every parsed node through encodeProxyUri -> parseProxyUri
    for (const node of parsed.nodes) {
      const encoded = encodeProxyUri(node);
      expect(encoded).toBeTruthy();
      if (!encoded) throw new Error('Expected encoded URI');
      const reparsed = parseProxyUri(encoded, node.id);
      expect(reparsed?.protocol).toBe(node.protocol);
      expect(reparsed?.server).toBe(node.server);
      expect(reparsed?.port).toBe(node.port);
      expect(reparsed?.name).toBe(node.name);
    }
  });

  it('preserves Hysteria2 pinSHA256/fingerprint cert pinning, hop-interval, and case-insensitive insecure params', () => {
    const uri =
      'hysteria2://pass123@hy2.example.com:35000/?sni=www.apple.com&allowInsecure=0&Insecure=1&mport=35000-39000&hop-interval=30&pinSHA256=sha256:abcdef0123456789#HY2%20Test';
    const parsed = parseProxyUri(uri, 'hy2-1');
    expect(parsed?.protocol).toBe('hysteria2');
    expect(parsed?.ports).toBe('35000-39000');
    expect(parsed?.hopInterval).toBe(30);
    expect(parsed?.tls?.skipCertVerify).toBe(true);
    expect(parsed?.tls?.certFingerprint).toBe('sha256:abcdef0123456789');

    const reEncoded = parsed ? encodeProxyUri(parsed) : null;
    expect(reEncoded).toContain('pinSHA256=');
    expect(reEncoded).toContain('hop-interval=30');

    const clashYaml = `
proxies:
  - name: HY2 Pin
    type: hysteria2
    server: hy2.example.com
    port: 443
    password: secret
    sni: www.apple.com
    fingerprint: abcdef0123456789abcdef0123456789
    client-fingerprint: chrome
    hop-interval: 20
`;
    const sub = parseSubscription(clashYaml);
    expect(sub.nodes).toHaveLength(1);
    expect(sub.nodes[0]?.tls?.certFingerprint).toBe('abcdef0123456789abcdef0123456789');
    expect(sub.nodes[0]?.tls?.fingerprint).toBe('chrome');
    expect(sub.nodes[0]?.hopInterval).toBe(20);
  });

  it('parses base64 subscription, legacy ss://, Clash YAML, and Sing-box JSON', () => {
    const legacySs = `ss://${encodeBase64Utf8('chacha20-ietf-poly1305:mypass@1.2.3.4:8888')}#LegacySS`;
    const base64Sub = encodeBase64Utf8(legacySs);
    const resB64 = parseSubscription(base64Sub);
    expect(resB64.format).toBe('base64-uri');
    expect(resB64.nodes[0]).toMatchObject({
      protocol: 'ss',
      cipher: 'chacha20-ietf-poly1305',
      server: '1.2.3.4',
      port: 8888,
      name: 'LegacySS',
    });

    const clashYaml = `
proxies:
  - name: "HY2 Node"
    type: hysteria2
    server: hy.example.com
    port: 443
    password: pw
    up: 100 Mbps
    down: 500 Mbps
    ports: 30000-40000
    sni: hy.example.com
  - name: "AnyTLS Node"
    type: anytls
    server: any.example.com
    port: 9101
    password: anypass
    client-fingerprint: chrome
    udp: true
    sni: any.example.com
`;
    const resClash = parseSubscription(clashYaml);
    expect(resClash.format).toBe('clash-yaml');
    expect(resClash.nodes[0]).toMatchObject({
      protocol: 'hysteria2',
      upMbps: 100,
      downMbps: 500,
      ports: '30000-40000',
    });
    expect(resClash.nodes[1]).toMatchObject({
      protocol: 'anytls',
      server: 'any.example.com',
      port: 9101,
      password: 'anypass',
      udp: true,
      tls: {
        enabled: true,
        serverName: 'any.example.com',
        fingerprint: 'chrome',
      },
    });

    const singboxJson = JSON.stringify({
      outbounds: [
        { type: 'direct', tag: 'direct' },
        { type: 'vless', tag: 'SB VLESS', server: 'sb.example.com', server_port: 443, uuid: 'abc' },
      ],
    });
    const resSb = parseSubscription(singboxJson);
    expect(resSb.format).toBe('singbox-json');
    expect(resSb.nodes).toHaveLength(1);
    expect(resSb.nodes[0]?.name).toBe('SB VLESS');
  });

  it('parses Subscription-Userinfo headers and detects client User-Agents / aliases', () => {
    expect(
      parseUserinfoHeader('upload=1048576; download=2097152; total=10737418240; expire=1767225600'),
    ).toEqual({
      upload: 1048576,
      download: 2097152,
      total: 10737418240,
      expire: 1767225600,
    });
    expect(parseUserinfoHeader(null)).toEqual({
      upload: null,
      download: null,
      total: null,
      expire: null,
    });

    expect(detectTargetFromUserAgent('SFA/1.12.0 (sing-box)')).toBe('singbox');
    expect(detectTargetFromUserAgent('Karing/1.0.0')).toBe('singbox');
    expect(detectTargetFromUserAgent('clash-verge/v2.2.3')).toBe('mihomo');
    expect(detectTargetFromUserAgent('Surge iOS/5.0')).toBe('surge');
    expect(detectTargetFromUserAgent('Loon/3.0')).toBe('loon');
    expect(detectTargetFromUserAgent('Shadowrocket/2.2')).toBe('shadowrocket');
    expect(detectTargetFromUserAgent('Quantumult%20X/1.4')).toBe('quanx');
    expect(detectTargetFromUserAgent('curl/8.0')).toBe('mihomo');

    expect(normalizeTargetAlias('clashmeta')).toBe('mihomo');
    expect(normalizeTargetAlias('sfa')).toBe('singbox');
    expect(normalizeTargetAlias('qx')).toBe('quanx');
    expect(normalizeTargetAlias('sr')).toBe('shadowrocket');
    expect(normalizeTargetAlias('uri')).toBe('base64');
    expect(normalizeTargetAlias('unknown')).toBeNull();
  });

  it('auto-parses subscription names and update intervals from headers and URLs', () => {
    expect(
      parseSubscriptionName(
        {
          'content-disposition': "attachment;filename*=UTF-8''%E8%B5%94%E9%92%B1%E6%9C%BA%E5%9C%BA",
        },
        'https://example.com/sub',
      ),
    ).toEqual({ name: '赔钱机场', source: 'content-disposition' });

    const b64Title = encodeBase64Utf8('赔钱机场');
    expect(
      parseSubscriptionName(
        new Headers({ 'Profile-Title': `base64:${b64Title}` }),
        'https://example.com/sub',
      ),
    ).toEqual({ name: '赔钱机场', source: 'profile-title' });

    expect(
      parseSubscriptionName({ 'content-disposition': 'attachment; filename="MyAirport.yaml"' }),
    ).toEqual({ name: 'MyAirport', source: 'content-disposition' });

    expect(
      parseSubscriptionName({}, 'https://example.com/sub#%E6%88%91%E7%9A%84%E8%AE%A2%E9%98%85'),
    ).toEqual({ name: '我的订阅', source: 'url-fragment' });

    expect(
      parseSubscriptionName({}, 'https://sub.airport.dev/api/v1/client/subscribe?token=123'),
    ).toEqual({ name: 'sub.airport.dev', source: 'hostname' });

    expect(parseUpdateIntervalHeader('24')).toBe(24);
    expect(parseUpdateIntervalHeader('invalid')).toBeNull();
  });
});

describe('parsers — socks5h and plain-text static residential proxies', () => {
  it('parses socks5h:// URIs alongside standard socks5://', () => {
    const parsed = parseSubscription('socks5h://alice:secret@203.0.113.5:1080#JP-Home');
    expect(parsed.nodes).toHaveLength(1);
    expect(parsed.nodes[0]).toMatchObject({
      protocol: 'socks5',
      server: '203.0.113.5',
      port: 1080,
      username: 'alice',
      password: 'secret',
      name: 'JP-Home',
    });
  });

  it('parses plain IP:PORT, IP:PORT:USER:PASS, [IPv6]:PORT:USER:PASS and Base64-wrapped lists', () => {
    const raw = [
      '198.51.100.1:8080',
      '198.51.100.2:8081:resuser:respass',
      '[2001:db8::1]:3128:v6user:v6pass',
    ].join('\n');

    const direct = parseSubscription(raw);
    expect(direct.format).toBe('uri-list');
    expect(direct.nodes).toHaveLength(3);
    expect(direct.nodes[0]).toMatchObject({ protocol: 'http', server: '198.51.100.1', port: 8080 });
    expect(direct.nodes[1]).toMatchObject({
      protocol: 'http',
      server: '198.51.100.2',
      port: 8081,
      username: 'resuser',
      password: 'respass',
    });
    expect(direct.nodes[2]).toMatchObject({
      protocol: 'http',
      server: '2001:db8::1',
      port: 3128,
      username: 'v6user',
      password: 'v6pass',
    });

    const b64 = parseSubscription(Buffer.from(raw, 'utf8').toString('base64'));
    expect(b64.format).toBe('base64-uri');
    expect(b64.nodes).toHaveLength(3);
  });

  it('does not misclassify invalid IPv4 or arbitrary key:value text as plain proxies', () => {
    const invalid = parseSubscription('999.1.1.1:8080\nfoo:bar\n<html>hello</html>');
    expect(invalid.nodes).toHaveLength(0);
  });
});

describe('parsers — strict IPv6 rejection', () => {
  it('rejects malformed bracketed IPv6 addresses like [:] or [::::]', () => {
    const res = parseSubscription('[:]:8080\n[::::]:8080');
    expect(res.nodes).toHaveLength(0);
  });
});
