from pathlib import Path

from jinja2 import Environment, FileSystemLoader, select_autoescape

TEMPLATE_DIR = Path(__file__).parent / "templates"

# Words the Tier 2 alert must never contain, per the design doc's alert-tone rules.
BANNED_WORDS = ("decline", "dementia", "cognitive", "impairment")

# Plain-language framings, per docs/SCHEMAS.md's feature-group table. Raw stat names
# must never reach the caregiver-facing copy.
FEATURE_GROUP_LABELS = {
    "keystroke": "Typing rhythm",
    "linguistic": "Writing clarity",
    "mouse": "Mouse steadiness",
    "usage": "Routine shape",
    "composite": "Overall steadiness",
}

_env = Environment(
    loader=FileSystemLoader(TEMPLATE_DIR),
    autoescape=select_autoescape(["html"]),
)


def _lowercase_first(text: str) -> str:
    return text[:1].lower() + text[1:] if text else text


def _join_signal_labels(labels: list[str]) -> str:
    parts = [_lowercase_first(label) for label in labels]
    if len(parts) == 1:
        return parts[0]
    if len(parts) == 2:
        return f"{parts[0]} and {parts[1]}"
    return ", ".join(parts[:-1]) + f", and {parts[-1]}"


def build_subject(display_name: str) -> str:
    return f"An update about {display_name}'s steadiness patterns"


def render_tier2_alert(
    *,
    display_name: str,
    duration_weeks: int,
    signal_labels: list[str],
    dashboard_url: str,
    include_review_context: bool = False,
    review_user_id: str | None = None,
    review_caregiver_email: str | None = None,
    review_dedup_key: str | None = None,
) -> tuple[str, str]:
    """Renders the Tier 2 caregiver alert email. Returns (subject, html_body)."""
    template = _env.get_template("tier2_alert.html")
    signal_list = _join_signal_labels(signal_labels)
    html_body = template.render(
        display_name=display_name,
        duration_weeks=duration_weeks,
        signal_labels=signal_labels,
        signal_list=signal_list,
        dashboard_url=dashboard_url,
        include_review_context=include_review_context,
        review_user_id=review_user_id,
        review_caregiver_email=review_caregiver_email,
        review_dedup_key=review_dedup_key,
    )
    return build_subject(display_name), html_body
