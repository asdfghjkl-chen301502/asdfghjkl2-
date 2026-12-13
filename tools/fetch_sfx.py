#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
下载真实枪声素材（全部 CC0 / 公有领域，可商用、无需署名）

用法（Windows 用 python 或 py，macOS/Linux 用 python3）：
    python tools\fetch_sfx.py              # 下载全部
    python tools\fetch_sfx.py rifle sniper # 只下指定类别
    python tools\fetch_sfx.py --dry-run    # 只列出将要下载的内容，不实际下载

如果某个站点下载失败，脚本会跳过并继续，不会中断。
失败的素材会在游戏中自动回退到程序合成音。

下载后文件按 sfx/<类别>/<文件名> 放好，游戏启动即自动加载。
下载失败的文件会被跳过，游戏对缺失文件自动回退到程序合成音。
"""
import json
import os
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SFX = os.path.join(ROOT, 'sfx')
MANIFEST = os.path.join(SFX, 'manifest.json')

UA = ('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/120.0 Safari/537.36')


def load_manifest():
    with open(MANIFEST, encoding='utf-8') as f:
        return json.load(f)


def download(url, dest):
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        data = r.read()
    if len(data) < 512:
        raise ValueError('文件过小 (%d 字节)，可能是错误页' % len(data))
    with open(dest, 'wb') as f:
        f.write(data)
    return len(data)


def main():
    man = load_manifest()
    groups = man['groups']

    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    dry = '--dry-run' in sys.argv

    targets = args if args else list(groups.keys())

    total = ok = fail = 0
    for g in targets:
        if g not in groups:
            print('  ! 未知类别: %s' % g)
            continue
        info = groups[g]
        desc = info.get('_对应游戏枪械') or info.get('_用途') or ''
        print('\n[%s] %s' % (g, desc))
        for f in info.get('files', []):
            rel = f['path']
            dest = os.path.join(SFX, rel)
            total += 1
            if os.path.exists(dest) and os.path.getsize(dest) > 512:
                print('  = 已存在  %s' % rel)
                ok += 1
                continue
            if dry:
                print('  ? 将下载  %s  <- %s' % (rel, f['src']))
                continue
            try:
                n = download(f['url'], dest)
                print('  + %-42s %6.1f KB  %s' % (rel, n / 1024.0, f['src']))
                ok += 1
            except Exception as e:
                print('  x %-42s 失败: %s' % (rel, e))
                fail += 1

    print('\n完成：成功 %d / 跳过 %d / 共 %d' % (ok, fail, total))
    if fail:
        print('部分文件下载失败，游戏会自动对缺失文件回退到程序合成音。')
    print('\n提示：真实素材需要通过 http 访问（file:// 下浏览器会拦截）。')
    print('      请运行 start.sh（或 start.bat）启动本地服务器后再打开游戏。')


if __name__ == '__main__':
    main()
