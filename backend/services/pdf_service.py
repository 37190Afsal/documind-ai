
from pathlib import Path
from pypdf import PdfReader


def extract_pdf_text(file_path: Path):

    try:

        reader = PdfReader(
            str(file_path),
            strict=False
        )

        # Check encryption
        if reader.is_encrypted:

            try:
                reader.decrypt("")

            except Exception:
                raise ValueError(
                    "Password-protected PDFs are not supported"
                )

        extracted_pages = []

        # Extract text from every page
        for page in reader.pages:

            page_text = page.extract_text() or ""

            extracted_pages.append(page_text)

        # Combine page contents
        extracted_text = "\n\n".join(
            extracted_pages
        ).strip()

        return extracted_text, len(reader.pages)

    except ValueError:
        raise

    except Exception as exc:

        raise ValueError(
            "Unable to read this PDF file"
        ) from exc
