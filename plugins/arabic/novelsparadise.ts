import { Plugin } from '@/types/plugin';
import { defaultCover } from '@libs/defaultCover';
import { fetchApi } from '@libs/fetch';
import { NovelStatus } from '@libs/novelStatus';
import { load } from 'cheerio';

class NovelsParadise implements Plugin.PluginBase {
  id = 'novelsparadise';
  name = 'Novels Paradise';
  version = '1.1.13';
  icon = 'multisrc/lightnovelwp/novelsparadise/icon.png';
  site = 'https://novelsparadise.site/np-light/';

  resolveUrl(path: string): string {
    const url = new URL(path, this.site);
    if (url.origin !== new URL(this.site).origin) {
      throw new Error('Invalid Novels Paradise URL');
    }
    if (!url.pathname.startsWith('/np-light/')) {
      url.pathname = '/np-light' + url.pathname;
    }
    return url.href;
  }

  private relativePath(href: string): string {
    return this.resolveUrl(href).slice(this.site.length);
  }

  private async fetchPage(path: string) {
    const response = await fetchApi(this.resolveUrl(path));
    if (!response.ok) {
      throw new Error(
        `Could not reach site (${response.status}) try to open in webview.`,
      );
    }
    return load(await response.text());
  }

  private async list(
    route: string,
    params: Record<string, string>,
  ): Promise<Plugin.NovelItem[]> {
    const $ = await this.fetchPage(`${route}?${new URLSearchParams(params)}`);
    const novels: Plugin.NovelItem[] = [];
    $('.series-grid .series-card-main').each((_, card) => {
      const link = $(card);
      const href = link.attr('href');
      const name = link.find('h2').text().trim();
      if (href && name) {
        novels.push({
          path: this.relativePath(href),
          name,
          cover: link.find('img').attr('src') || defaultCover,
        });
      }
    });
    return novels;
  }

  popularNovels(
    pageNo: number,
    { showLatestNovels }: Plugin.PopularNovelsOptions,
  ): Promise<Plugin.NovelItem[]> {
    return this.list('series-list/', {
      page: String(pageNo),
      order: showLatestNovels ? 'updated' : 'popular',
    });
  }

  searchNovels(searchTerm: string, pageNo: number): Promise<Plugin.NovelItem[]> {
    return this.list('search/', { q: searchTerm, page: String(pageNo) });
  }

  async parseNovel(path: string): Promise<Plugin.SourceNovel> {
    const $ = await this.fetchPage(path);
    const name = $('.series-hero h1').first().text().trim();
    if (!name) throw new Error('Novels Paradise series title missing');

    const chapters: Plugin.ChapterItem[] = [];
    $('.chapter-list a.chapter-row').each((_, row) => {
      const link = $(row);
      const href = link.attr('href');
      const number = link.attr('data-chapter-sort');
      const chapterNumber = Number(number);
      if (href && number && Number.isFinite(chapterNumber)) {
        chapters.push({
          name: link.find('span').first().text().trim(),
          path: this.relativePath(href),
          chapterNumber,
          releaseTime: link.find('time').text().trim().split(' ')[0],
        });
      }
    });
    chapters.sort((a, b) => a.chapterNumber - b.chapterNumber);

    const authorLabel = $('.series-info-list dt').filter(
      (_, label) => $(label).text().trim() === 'المؤلف',
    );
    return {
      path,
      name,
      author: authorLabel.first().next('dd').text().trim(),
      cover: $('.series-cover-poster').attr('src') || defaultCover,
      genres: $('.series-hero .tag-list a')
        .map((_, tag) => $(tag).text().trim())
        .get()
        .join(', '),
      summary: $('.series-page .description').first().text().trim(),
      status: NovelStatus.Unknown,
      chapters,
    };
  }

  async parseChapter(path: string): Promise<string> {
    const $ = await this.fetchPage(path);
    const content = $('.chapter-content').first();
    content.find('script, style, iframe, object, embed, form').remove();
    content.find('*').each((_, element) => {
      const tag = $(element);
      for (const [attribute, value] of Object.entries(element.attribs)) {
        if (/^on/i.test(attribute) || /^\s*javascript:/i.test(value)) {
          tag.removeAttr(attribute);
        }
      }
    });
    const html = content.html()?.trim();
    if (!html || !content.text().trim()) {
      throw new Error('Novels Paradise chapter text is unavailable.');
    }
    return html;
  }
}

export default new NovelsParadise();
