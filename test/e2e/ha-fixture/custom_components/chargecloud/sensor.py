"""One sensor per charging point, shaped like the real chargecloud sensors.

The e2e suite uses the points below. The demo instance (docker-compose.demo.yml) mounts its own list as
/config/chargecloud_points.json: {"prefix", "manufacturer", "sites": {key: [name, street, postcode, lat, lon,
connector]}, "points": [[key, site, EVSE ID, status]]}.
"""

import json
from pathlib import Path

from homeassistant.components.sensor import SensorEntity
from homeassistant.helpers.device_registry import DeviceInfo

DOMAIN = "chargecloud"

TYPE2 = {"standard": "IEC_62196_T2", "power_type": "AC_3_PHASE", "max_power": 22, "format": "SOCKET"}
CCS = {"standard": "IEC_62196_T2_COMBO", "power_type": "DC", "max_power": 150, "format": "CABLE"}

SITES = {
    "alex": ("E2E Alexanderplatz", "Alexanderplatz 1", "10178", 52.5219, 13.4132, TYPE2),
    "europa": ("E2E Europaplatz", "Europaplatz 1", "10557", 52.5250, 13.3694, CCS),
}

# (key, site, EVSE ID, initial OCPI status): the suite looks these entity ids up as sensor.e2e_<key>.
POINTS = [
    ("alex_1", "alex", "DE*E2E*E0001*1", "AVAILABLE"),
    ("alex_2", "alex", "DE*E2E*E0001*2", "CHARGING"),
    ("alex_3", "alex", "DE*E2E*E0001*3", "OUTOFORDER"),
    ("europa_1", "europa", "DE*E2E*E0002*1", "AVAILABLE"),
    ("europa_2", "europa", "DE*E2E*E0002*2", "AVAILABLE"),
]


class ChargingPoint(SensorEntity):
    """A charging point whose state is its OCPI status."""

    _attr_has_entity_name = True
    _attr_name = None
    _attr_should_poll = False

    def __init__(self, key, site, evse_id, status, sites=SITES, prefix="e2e", manufacturer="E2E") -> None:
        name, street, postcode, lat, lon, connector = sites[site]
        self.entity_id = f"sensor.{prefix}_{key}"
        self._attr_unique_id = evse_id
        self._attr_native_value = status
        self._attr_extra_state_attributes = {
            "address": street,
            "postal_code": postcode,
            "city": "Berlin",
            "country": "DEU",
            "latitude": lat,
            "longitude": lon,
            "connectors": [connector],
        }
        self._attr_device_info = DeviceInfo(identifiers={(DOMAIN, evse_id)}, name=name, manufacturer=manufacturer)


def _load(path: Path):
    return json.loads(path.read_text()) if path.exists() else None


async def async_setup_entry(hass, entry, async_add_entities) -> None:
    """Add every fixture charging point, or the demo's from its own list."""
    custom = await hass.async_add_executor_job(_load, Path(hass.config.path("chargecloud_points.json")))
    if custom is None:
        async_add_entities(ChargingPoint(*point) for point in POINTS)
        return
    options = {"sites": custom["sites"], "prefix": custom["prefix"], "manufacturer": custom["manufacturer"]}
    async_add_entities(ChargingPoint(*point, **options) for point in custom["points"])
