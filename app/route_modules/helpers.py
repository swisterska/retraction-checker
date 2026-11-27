"""Provide shared login checks for API routes.

This module gets the logged-in user's ID from the session, creates the
response shown to users who are not logged in, and protects selected
routes so only logged-in users can use them.
"""

from functools import wraps
# Sesssion allows to check if user is logged in.
from flask import jsonify, session


def current_user_id():
    """Get the current user's ID from the session.

    Returns:
        int | None: The user ID if it is an integer; otherwise, None.
    """

    user_id = session.get("user_id")
    return user_id if isinstance(user_id, int) else None


def authentication_required():
    """Create a standard JSON response for an user who is not logged in.

    Returns:
        tuple: The JSON error message and HTTP status code 401.
    """

    return jsonify({
        "status": "error",
        "message": "Authentication required.",
    }), 401


def login_required(view):
    """Allow a route to run only when a user is logged in.

    If no user is logged in, return a 401 response. Otherwise, run the
    original route function.

    Args:
        view: The route function to protect.

    Returns:
        The protected route function.
    """

    @wraps(view)
    def wrapped(*args, **kwargs):
        if current_user_id() is None:
            return authentication_required()
        return view(*args, **kwargs)

    return wrapped
