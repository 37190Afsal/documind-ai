def split_text(text: str, chunk_size: int = 1000, overlap: int = 200):
    """
    Split extracted PDF text into smaller chunks.

    Args:
        text: Extracted PDF text.
        chunk_size: Maximum characters in each chunk.
        overlap: Number of overlapping characters.

    Returns:
        List of text chunks.
    """

    if not text or not text.strip():
        return []

    if chunk_size <= 0:
        raise ValueError("Chunk size must be greater than zero")

    if overlap < 0 or overlap >= chunk_size:
        raise ValueError("Overlap must be smaller than chunk size")

    text = " ".join(text.split())

    chunks = []
    start = 0

    while start < len(text):

        end = start + chunk_size

        # Avoid cutting words in the middle
        if end < len(text):
            space_position = text.rfind(" ", start, end)

            if space_position > start:
                end = space_position

        chunk = text[start:end].strip()

        if chunk:
            chunks.append(chunk)

        if end >= len(text):
            break

        start = end - overlap

    return chunks