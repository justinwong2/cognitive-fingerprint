import pytest

from app.notifications.renderer import BANNED_WORDS, build_subject, render_tier2_alert


@pytest.mark.notifications
def test_subject_matches_expected_pattern() -> None:
    assert build_subject("Mum") == "An update about Mum's steadiness patterns"


@pytest.mark.notifications
def test_rendered_email_never_contains_banned_words() -> None:
    _, html_body = render_tier2_alert(
        display_name="Mum",
        duration_weeks=6,
        signal_labels=["Typing rhythm", "Mouse steadiness", "Writing clarity"],
        dashboard_url="https://example.test/dashboard",
    )

    lowered = html_body.lower()
    for word in BANNED_WORDS:
        assert word not in lowered


@pytest.mark.notifications
def test_rendered_email_includes_confound_disclaimer_and_single_cta() -> None:
    _, html_body = render_tier2_alert(
        display_name="Mum",
        duration_weeks=6,
        signal_labels=["Typing rhythm"],
        dashboard_url="https://example.test/dashboard",
    )

    assert "not a diagnosis" in html_body
    assert "stress, medication, or illness" in html_body
    assert html_body.count("View the dashboard") == 1


@pytest.mark.notifications
def test_rendered_email_substitutes_placeholders() -> None:
    subject, html_body = render_tier2_alert(
        display_name="Aunt Rose",
        duration_weeks=8,
        signal_labels=["Typing rhythm", "Mouse steadiness"],
        dashboard_url="https://example.test/dashboard/abc",
    )

    assert subject == "An update about Aunt Rose's steadiness patterns"
    assert "Aunt Rose" in html_body
    assert "8 weeks" in html_body
    assert "typing rhythm and mouse steadiness" in html_body
    assert 'href="https://example.test/dashboard/abc"' in html_body
    assert "{{" not in html_body


@pytest.mark.notifications
def test_rendered_email_excludes_review_context_by_default() -> None:
    _, html_body = render_tier2_alert(
        display_name="Mum",
        duration_weeks=6,
        signal_labels=["Typing rhythm"],
        dashboard_url="https://example.test/dashboard",
        review_user_id="usr_demo_001",
        review_caregiver_email="caregiver@example.test",
        review_dedup_key="usr_demo_001:tier_2:demo",
    )

    assert "Mailpit review context" not in html_body
    assert "caregiver@example.test" not in html_body
    assert "usr_demo_001" not in html_body


@pytest.mark.notifications
def test_rendered_email_includes_mailpit_review_context_when_requested() -> None:
    _, html_body = render_tier2_alert(
        display_name="Mum",
        duration_weeks=6,
        signal_labels=["Typing rhythm", "Mouse steadiness"],
        dashboard_url="https://example.test/dashboard",
        include_review_context=True,
        review_user_id="usr_demo_001",
        review_caregiver_email="caregiver@example.test",
        review_dedup_key="usr_demo_001:tier_2:demo",
    )

    assert "Mailpit review context" in html_body
    assert "usr_demo_001" in html_body
    assert "caregiver@example.test" in html_body
    assert "opted-in caregiver for Mum" in html_body
    assert "usr_demo_001:tier_2:demo" in html_body
    assert "Typing rhythm, Mouse steadiness" in html_body
