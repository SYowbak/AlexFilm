export interface Z01SearchResult {
  id: string
  title: string
  original_title?: string
  year?: number
  type: 'movie' | 'series'
  poster?: string
  kinopoisk_id?: number
  imdb_id?: string
}

export interface Z01PlayerResponse {
  streams?: Array<{
    url: string
    quality?: string
    mime?: string
    headers?: Record<string, string>
  }>
  subtitles?: Array<{
    url: string
    lang: string
    format: 'vtt' | 'srt' | 'ass'
  }>
}