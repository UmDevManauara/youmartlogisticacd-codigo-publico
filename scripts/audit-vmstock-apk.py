"""Inventário estático, sem rede e sem executar o APK. Requer saídas do AOTopsy."""
import argparse
import hashlib
import json
import pathlib
import re
import struct
import zipfile


def manifest_elements(data):
    """Lê string pool e elementos do Android Binary XML; não carrega código."""
    strings, elements, offset = [], [], 8
    while offset + 8 <= len(data):
        kind, header_size, size = struct.unpack_from('<HHI', data, offset)
        if size < header_size or offset + size > len(data):
            raise ValueError('Chunk inválido no manifesto')
        if kind == 1:
            count, _, flags, start, _ = struct.unpack_from('<IIIII', data, offset + 8)
            positions = struct.unpack_from('<' + 'I' * count, data, offset + header_size)

            def length8(pos):
                n = data[pos]
                return (((n & 127) << 8) | data[pos + 1], pos + 2) if n & 128 else (n, pos + 1)

            for position in positions:
                pos = offset + start + position
                if flags & 256:
                    _, pos = length8(pos)
                    n, pos = length8(pos)
                    strings.append(data[pos:pos + n].decode('utf8'))
                else:
                    n = struct.unpack_from('<H', data, pos)[0]
                    pos += 2
                    if n & 32768:
                        n = ((n & 32767) << 16) | struct.unpack_from('<H', data, pos)[0]
                        pos += 2
                    strings.append(data[pos:pos + n * 2].decode('utf-16-le'))
        elif kind == 0x102:
            ext = offset + 16
            _, name, attr_start, attr_size, attr_count = struct.unpack_from('<IIHHH', data, ext)
            attributes = {}
            for i in range(attr_count):
                pos = ext + attr_start + i * attr_size
                _, attr_name, raw, _, _, value_type, value = struct.unpack_from('<IIIHBBI', data, pos)
                if raw != 0xffffffff:
                    decoded = strings[raw]
                elif value_type == 3:
                    decoded = strings[value]
                elif value_type == 18:
                    decoded = bool(value)
                elif value_type in (16, 17):
                    decoded = value
                else:
                    decoded = hex(value)
                attributes[strings[attr_name]] = decoded
            elements.append({'tag': strings[name], 'attributes': attributes})
        offset += size
    return elements


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base-apk', required=True, type=pathlib.Path)
    parser.add_argument('--arm64-apk', required=True, type=pathlib.Path)
    parser.add_argument('--metadata', required=True, type=pathlib.Path)
    parser.add_argument('--recovered-root', required=True, type=pathlib.Path)
    parser.add_argument('--out', required=True, type=pathlib.Path)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    evidence = args.out / 'evidencias'
    evidence.mkdir(exist_ok=True)

    def save(path, value):
        path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')

    with zipfile.ZipFile(args.base_apk) as archive:
        manifest = manifest_elements(archive.read('AndroidManifest.xml'))
        assets = [n for n in archive.namelist() if n.startswith('assets/flutter_assets/assets/')]
    with zipfile.ZipFile(args.arm64_apk) as archive:
        native = [n for n in archive.namelist() if n.endswith('.so')]
        libapp = archive.read('lib/arm64-v8a/libapp.so')
    libraries = [json.loads(line) for line in (args.metadata / 'library_functions.jsonl').read_text(encoding='utf8').splitlines()]
    own = [lib for lib in libraries if lib['url'].startswith('package:vmstock/')]
    native_functions = [json.loads(line) for line in (args.metadata / 'functions.jsonl').read_text(encoding='utf8').splitlines()]
    symbols_by_suffix = {}
    for fn in native_functions:
        symbols_by_suffix.setdefault(fn['name'].rsplit('_', 1)[-1], []).append(
            {'pc': fn['pc'], 'name': fn['name'], 'size': fn['size']}
        )
    snapshot = json.loads((args.metadata / 'snapshot.json').read_text(encoding='utf8'))
    inventory = {
        'analysis_date': '2026-10-19',
        'scope': 'Análise estática do APK; campos de manifesto não comprovam uso efetivo de cada permissão.',
        'snapshot_profile': {key: snapshot.get(key) for key in ('arch', 'dart_version', 'compressed_pointers')},
        'tool': 'AOTopsy v1.6.0; o perfil de versão é uma identificação da ferramenta, não garantia do SDK exato.',
        'artifacts': [
            {'name': args.base_apk.name, 'sha256': hashlib.sha256(args.base_apk.read_bytes()).hexdigest()},
            {'name': args.arm64_apk.name, 'sha256': hashlib.sha256(args.arm64_apk.read_bytes()).hexdigest()},
            {'name': 'libapp.so', 'sha256': hashlib.sha256(libapp).hexdigest()},
        ],
        'manifest': manifest,
        'native_libraries': native,
        'asset_paths': assets,
        'own_library_count': len(own),
        'own_function_name_count': sum(lib['func_count'] for lib in own),
        'own_libraries': own,
    }
    save(args.out / 'inventario-apk.json', inventory)

    # Só fontes recuperadas do pacote vmstock. Nenhuma resposta de login ou URL
    # de ativação entra neste levantamento.
    methods = {}
    for path in sorted(args.recovered_root.glob('recovered-*/vmstock/**/*.dart')):
        text = path.read_text(encoding='utf8')
        library = text.splitlines()[0].removeprefix('// Library: ')
        matches = list(re.finditer(r'^  dynamic (\w+)\([^\n]*', text, re.M))
        for i, match in enumerate(matches):
            body = text[match.start():matches[i + 1].start() if i + 1 < len(matches) else len(text)]
            key = library + '::' + match.group(1)
            methods[key] = {
                'library': library,
                'method': match.group(1),
                'literals': list(dict.fromkeys(re.findall(r'"([^"\n]+)"', body))),
                'calls': sorted(set(re.findall(r'\b([A-Z]\w*\.(?:get:|set:)?\w+)\(', body))),
                'source_line': text.count('\n', 0, match.start()) + 1,
                'native_symbols': symbols_by_suffix.get(match.group(1).rsplit('_', 1)[-1], []),
                'warning': 'Pseudocódigo recuperado; branches, aliases e argumentos podem estar incorretos.',
            }
    save(evidence / 'metodos-analisados.json', list(methods.values()))
    print(f'{len(own)} bibliotecas próprias; {len(methods)} métodos recuperados indexados. Sem chamadas de rede.')


if __name__ == '__main__':
    main()
