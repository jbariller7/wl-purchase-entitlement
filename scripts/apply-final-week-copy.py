"""Insert the individually authored final-week copy. No translation generation."""
import json
from pathlib import Path
from bs4 import BeautifulSoup

root = Path(__file__).resolve().parents[1]
page = root / 'public/beyondmockup'
copy = json.loads((root / 'scripts/final-week-copy.json').read_text(encoding='utf-8'))
keys = ('campaignLive', 'campaignRogue', 'campaignDeadline')
for lang, values in copy.items():
    path = page / 'i18n' / f'{lang}.json'
    bundle = json.loads(path.read_text(encoding='utf-8'))
    bundle['text'].update(dict(zip(keys, values, strict=True)))
    path.write_text(json.dumps(bundle, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    # A small, selected-language-only bundle for the legacy wonderlang.net notice.
    notice = root / 'public/campaign-notice' / f'{lang}.json'
    notice.parent.mkdir(exist_ok=True)
    notice.write_text(json.dumps(dict(zip(keys, values, strict=True)) | {'campaignBack': bundle['text']['campaignBack']}, ensure_ascii=False), encoding='utf-8')

path = page / 'index.html'
soup = BeautifulSoup(path.read_text(encoding='utf-8'), 'html.parser')
for node in soup.select('[data-i18n="campaignLive"]'):
    node.clear()
    node.append(copy['en'][0])
soup.select_one('meta[name="description"]')['content'] = copy['en'][0]
preview = soup.select_one('.campaign-preview')
for key, classname, text in [('campaignRogue', 'campaign-stretch-note', copy['en'][1]), ('campaignDeadline', 'campaign-deadline-note', copy['en'][2])]:
    if not soup.select_one(f'[data-i18n="{key}"]'):
        node = soup.new_tag('p', attrs={'class': classname, 'data-i18n': key})
        node.extend(BeautifulSoup(text, 'html.parser').contents)
        preview.append(node)
config_node = soup.select_one('#beyond-language-config')
config = json.loads(config_node.string)
config['version'] = 'fully-funded-20261204'
config['keys'] = list(dict.fromkeys(config['keys'] + list(keys)))
config_node.string = json.dumps(config, ensure_ascii=False)
for link in soup.select('link[href^="live-campaign.css"]'):
    link['href'] = 'live-campaign.css?v=20261204-funded'
path.write_text(str(soup), encoding='utf-8')
print(f'Updated {len(copy)} language bundles and campaign page.')
