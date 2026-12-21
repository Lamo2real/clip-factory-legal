from clipfactory_api import jobs


def test_youtube_thumbnail_forms() -> None:
    vid = "WExBE9BEEzc"
    want = f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
    assert jobs.youtube_thumbnail(f"https://www.youtube.com/watch?v={vid}") == want
    assert jobs.youtube_thumbnail(f"https://youtu.be/{vid}?t=5") == want
    assert jobs.youtube_thumbnail(f"https://www.youtube.com/shorts/{vid}") == want
    assert jobs.youtube_thumbnail(f"https://m.youtube.com/live/{vid}") == want
    assert jobs.youtube_thumbnail("https://www.youtube.com/@channel") is None
    assert jobs.youtube_thumbnail("https://www.youtube.com/watch?v=short") is None
