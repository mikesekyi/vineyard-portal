import re

from fastapi import HTTPException, status

COMMON_WEAK_PASSWORDS = {
    "password",
    "password1",
    "password123",
    "admin123",
    "12345678",
    "123456789",
    "qwerty123",
    "vineyard123",
    "faithledger123",
}


def validate_strong_password(
    password: str,
    hints: list[str | None] | None = None,
    *,
    as_http_exception: bool = True,
) -> str:
    pw = password or ""
    err_detail: str | None = None

    if len(pw) < 8:
        err_detail = "Password must be at least 8 characters long."
    elif not re.search(r"[A-Z]", pw):
        err_detail = "Password must include at least 1 uppercase letter."
    elif not re.search(r"[a-z]", pw):
        err_detail = "Password must include at least 1 lowercase letter."
    elif not re.search(r"\d", pw):
        err_detail = "Password must include at least 1 number."
    elif not re.search(r"[^A-Za-z0-9]", pw):
        err_detail = "Password must include at least 1 special character."
    else:
        lowered = pw.lower()
        if lowered in COMMON_WEAK_PASSWORDS:
            err_detail = "Please choose a stronger, less common password."
        else:
            for raw_hint in hints or []:
                hint = (raw_hint or "").strip().lower()
                if len(hint) >= 3 and hint in lowered:
                    err_detail = "Password should not contain your name, email, or phone."
                    break

    if err_detail:
        if as_http_exception:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=err_detail,
            )
        raise ValueError(err_detail)

    return pw