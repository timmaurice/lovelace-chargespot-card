"""Minimal stand-in for the chargecloud integration, used only by the e2e suite.

The card reads chargecloud sensors (platform "chargecloud"): one per EVSE, the OCPI status as
state, address and connectors as attributes, a device per EVSE named after the site. This
creates such sensors without network access; the suite changes states through the REST API.
"""

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

PLATFORMS = ["sensor"]


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up the fixture charging points."""
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Unload the fixture charging points."""
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
