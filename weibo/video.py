"""从微博搜索卡片提取直链，并将视频流保存为任务文件。"""
import re
import shutil
import tempfile
import time
from pathlib import Path
from urllib.parse import urljoin, urlsplit

import requests
from scrapy.utils.defer import maybe_deferred_to_future
from twisted.internet.defer import DeferredSemaphore
from twisted.internet.threads import deferToThread


VIDEO_SIZE_LIMIT = 512 * 1024 * 1024
DISK_RESERVE = 512 * 1024 * 1024
VIDEO_HOSTS = ('weibocdn.com', 'sinaimg.cn')
PLAYER_SOURCE = re.compile(r'''(?:^|[{,\s])['"]?src['"]?\s*:\s*(['"])(.*?)\1''')


class VideoError(ValueError):
    pass


def allowed_video_url(url):
    try:
        parts = urlsplit(url)
        host = parts.hostname or ''
        return (parts.scheme == 'https' and parts.username is None and parts.password is None
                and parts.port in (None, 443)
                and any(host == domain or host.endswith('.' + domain) for domain in VIDEO_HOSTS))
    except ValueError:
        return False


def find_video(selector, page_url, exclude_forwarded=False):
    nodes = './/video-player | .//video | .//video/source'
    if exclude_forwarded:
        condition = '[not(ancestor::div[@class="card-comment"])]'
        nodes = ' | '.join(node + condition for node in nodes.split(' | '))
    for player in selector.xpath(nodes):
        options = player.attrib.get(':options', '')
        sources = [player.attrib.get('src'), player.attrib.get('data-src')]
        sources.extend(match.group(2) for match in PLAYER_SOURCE.finditer(options))
        for source in filter(None, sources):
            try:
                url = urljoin(page_url, source.strip())
                if allowed_video_url(url) and urlsplit(url).path.lower().endswith('.mp4'):
                    return url
            except ValueError:
                continue
    return ''


def video_path(folder, post_id):
    if not isinstance(post_id, str) or not re.fullmatch(r'[0-9]{1,32}', post_id):
        raise VideoError('微博 ID 无效')
    directory = folder / 'videos'
    path = directory / f'{post_id}.mp4'
    if directory.is_symlink() or path.is_symlink():
        raise VideoError('视频路径无效')
    return path


def save_video(url, target):
    """下载完整 MP4 后再发布文件，失败时清理临时文件。"""
    if target.is_file():
        return False
    target.parent.mkdir(parents=True, exist_ok=True)
    deadline = time.monotonic() + 300
    free = shutil.disk_usage(target.parent).free - DISK_RESERVE
    if free <= 0:
        raise VideoError('磁盘空间不足')
    # 无 Cookie，并逐跳检查重定向地址。
    for _ in range(4):
        if not allowed_video_url(url):
            raise VideoError('视频来源不受支持')
        with requests.get(url, headers={'Referer': 'https://s.weibo.com/',
                                       'User-Agent': 'Mozilla/5.0', 'Accept-Encoding': 'identity'},
                          stream=True, timeout=(8, 15), allow_redirects=False) as response:
            location = response.headers.get('Location')
            if response.is_redirect and location:
                url = urljoin(url, location)
                continue
            if response.status_code != 200:
                raise VideoError(f'下载响应 HTTP {response.status_code}')
            length = response.headers.get('Content-Length', '')
            size = int(length) if length.isascii() and length.isdigit() and len(length) <= 20 else None
            if size is not None and size > min(VIDEO_SIZE_LIMIT, free):
                raise VideoError('视频超过大小限制或磁盘空间不足')
            temp = None
            try:
                received = 0
                header = bytearray()
                with tempfile.NamedTemporaryFile(dir=target.parent, suffix='.part', delete=False) as stream:
                    temp = Path(stream.name)
                    for chunk in response.iter_content(chunk_size=64 * 1024):
                        if time.monotonic() > deadline:
                            raise VideoError('视频下载超时')
                        received += len(chunk)
                        if received > min(VIDEO_SIZE_LIMIT, free):
                            raise VideoError('视频超过大小限制或磁盘空间不足')
                        if len(header) < 8:
                            header.extend(chunk[:8 - len(header)])
                            if len(header) == 8 and header[4:8] != b'ftyp':
                                raise VideoError('响应不是 MP4 视频')
                        stream.write(chunk)
                if received < 16 or (size is not None and received != size):
                    raise VideoError('视频下载不完整')
                temp.replace(target)
                return True
            finally:
                if temp is not None:
                    temp.unlink(missing_ok=True)
    raise VideoError('视频重定向次数过多')


class VideoPipeline:
    def __init__(self, crawler):
        self.crawler = crawler
        self.folder = Path(crawler.settings['ADMIN_JOB_DIR'])
        self.downloads = DeferredSemaphore(1)

    @classmethod
    def from_crawler(cls, crawler):
        return cls(crawler)

    async def process_item(self, item, spider):
        weibo = item['weibo']
        url = weibo.get('video_url')
        if url:
            try:
                target = video_path(self.folder, weibo['id'])
                saved = await maybe_deferred_to_future(self.downloads.run(deferToThread, save_video, url, target))
                if saved:
                    self.crawler.stats.inc_value('video/saved')
            except (requests.RequestException, OSError, ValueError) as exc:
                self.crawler.stats.inc_value('video/failed')
                # 网络异常可能携带带签名的原始 URL。
                reason = str(exc) if isinstance(exc, VideoError) else type(exc).__name__
                spider.logger.warning('微博 %s 的视频保存失败：%s', weibo['id'], reason)
        return item
