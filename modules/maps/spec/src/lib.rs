//! Spec of the Maps module: declarations only.

/// Shows maps: Apple Maps on iOS, and OpenStreetMap on Android and the web,
/// where MapLibre draws it. None of them needs a key.
#[crosstive::module(name = "Maps", kind = "platform", platforms(android, ios, web))]
pub trait Maps {
    /// Opens the way to a place in the system's maps app, or in Google Maps in
    /// a browser.
    async fn open_directions(&self, to: MapDestination) -> Result<(), MapsError>;
}

/// A map the user can move. Give it a size with `style`.
#[crosstive::view(name = "MapView", props = MapViewProps)]
pub trait MapView {
    /// Moves the map to `camera` in `duration_ms`: `500` unless set, and `0` to
    /// jump.
    fn move_to(&self, camera: MapCamera, duration_ms: Option<f64>);

    /// Moves the map so that it shows all `points`, with `padding` points of
    /// the screen around them: `48` unless set. Takes `duration_ms`: `500` unless
    /// set.
    fn show_points(&self, points: Vec<MapPoint>, padding: Option<f64>, duration_ms: Option<f64>);

    /// The map is on screen and can be moved.
    #[crosstive::event]
    fn loaded(&self);

    /// The map came to rest somewhere else.
    #[crosstive::event]
    fn moved(&self) -> MapRegion;

    /// The user tapped the map itself, not a marker or a shape.
    #[crosstive::event]
    fn pressed(&self) -> MapPoint;

    /// The user held a finger on the map, or clicked with the other mouse
    /// button.
    #[crosstive::event]
    fn long_pressed(&self) -> MapPoint;

    /// The user tapped a marker.
    #[crosstive::event]
    fn marker_pressed(&self) -> MapItem;

    /// The user dropped a marker with `draggable` somewhere else. The marker
    /// stays there until the app passes new `markers`.
    #[crosstive::event]
    fn marker_moved(&self) -> MapMarkerMove;

    /// The user tapped a line, an area, or a circle: the one on top.
    #[crosstive::event]
    fn shape_pressed(&self) -> MapItem;

    /// The map could not be drawn, such as without a network. Not sent on iOS,
    /// where the system tries again by itself.
    #[crosstive::event]
    fn failed(&self) -> MapFailure;
}

/// What a map shows. A marker or a point that is not on the globe is left out.
#[crosstive::record]
pub struct MapViewProps {
    /// What the map shows first. Later values do nothing: use `move_to`. The
    /// whole world unless set.
    pub initial_camera: Option<MapCamera>,
    /// The markers, each with an `id` of its own.
    pub markers: Option<Vec<MapMarker>>,
    /// Whether markers that would overlap become one with their number.
    /// Tapping it moves closer. `false` unless set.
    pub groups_markers: Option<bool>,
    /// The lines, such as a route, drawn in this order.
    pub lines: Option<Vec<MapLine>>,
    /// The areas, drawn under the lines.
    pub areas: Option<Vec<MapArea>>,
    /// The circles, drawn under the lines.
    pub circles: Option<Vec<MapCircle>>,
    /// Whether the map shows where the user is, once the app may know. Ask
    /// with `@crosstive/location` first. `false` unless set.
    pub shows_user: Option<bool>,
    /// Whether the map is dark. Follows the system unless set.
    pub dark: Option<bool>,
    /// The kind of map. `Standard` unless set.
    pub kind_ios: Option<MapKindIOS>,
    /// Address of a MapLibre style, for your own tiles or look on Android and
    /// the web. OpenFreeMap's unless set.
    pub style_url: Option<String>,
    /// Whether the user can move the map. `true` unless set.
    pub scrolls: Option<bool>,
    /// Whether the user can zoom. `true` unless set.
    pub zooms: Option<bool>,
    /// Whether the user can turn the map. `true` unless set.
    pub rotates: Option<bool>,
    /// Whether the user can tilt the map. `true` unless set.
    pub tilts: Option<bool>,
}

/// A place on the map, in degrees.
#[crosstive::record]
pub struct MapPoint {
    /// North of the equator, from `-90` to `90`.
    pub latitude: f64,
    /// East of Greenwich, from `-180` to `180`.
    pub longitude: f64,
}

/// Which part of the world a map shows, and from where.
#[crosstive::record]
pub struct MapCamera {
    /// Latitude of the middle.
    pub latitude: f64,
    /// Longitude of the middle.
    pub longitude: f64,
    /// How close: `1` shows the world, `5` a country, `10` a city, `15`
    /// streets, and `20` a building. One more shows half as much.
    pub zoom: f64,
    /// The direction at the top of the map, in degrees from north. `0` unless
    /// set.
    pub heading: Option<f64>,
    /// How far the map is tilted, in degrees from looking straight down. `0`
    /// unless set.
    pub tilt: Option<f64>,
}

/// What a map shows after it moved.
#[crosstive::record]
pub struct MapRegion {
    /// Latitude of the middle.
    pub latitude: f64,
    /// Longitude of the middle.
    pub longitude: f64,
    /// How close, as in `MapCamera`.
    pub zoom: f64,
    /// The direction at the top, in degrees from north.
    pub heading: f64,
    /// How far the map is tilted, in degrees.
    pub tilt: f64,
    /// The northernmost latitude on screen.
    pub north: f64,
    /// The southernmost latitude on screen.
    pub south: f64,
    /// The longitude of the right edge. Under `west` when the map shows the
    /// date line.
    pub east: f64,
    /// The longitude of the left edge.
    pub west: f64,
    /// Whether the user moved it, not the app.
    pub by_user: bool,
}

/// A pin, or a picture, at a place.
#[crosstive::record]
pub struct MapMarker {
    /// Which marker this is, in events.
    pub id: String,
    /// Latitude of the place.
    pub latitude: f64,
    /// Longitude of the place.
    pub longitude: f64,
    /// The name of the place, shown under the marker.
    pub title: Option<String>,
    /// Color of the pin, as `#rrggbb` or `#rrggbbaa`. Red unless set.
    pub color: Option<String>,
    /// A picture in place of the pin, as an `https://` or `file://` URI, or
    /// the `uri` React Native gives for a picture of the app. Its middle is on
    /// the place.
    pub image_uri: Option<String>,
    /// How wide the picture is on screen; its height follows. `40` unless set.
    pub image_width: Option<f64>,
    /// Whether the user can drag the marker, after a long press on a touch
    /// screen. `false` unless set.
    pub draggable: Option<bool>,
}

/// A line through points.
#[crosstive::record]
pub struct MapLine {
    /// Which shape this is, in events.
    pub id: String,
    /// The points, from one end to the other.
    pub points: Vec<MapPoint>,
    /// Color, as `#rrggbb` or `#rrggbbaa`. Blue unless set.
    pub color: Option<String>,
    /// Width on screen. `4` unless set.
    pub width: Option<f64>,
}

/// An area with corners.
#[crosstive::record]
pub struct MapArea {
    /// Which shape this is, in events.
    pub id: String,
    /// The corners, in order around the area.
    pub points: Vec<MapPoint>,
    /// Color of the inside, as `#rrggbb` or `#rrggbbaa`. A light blue unless
    /// set.
    pub color: Option<String>,
    /// Color of the edge. Blue unless set.
    pub edge_color: Option<String>,
    /// Width of the edge on screen. `2` unless set; `0` draws none.
    pub edge_width: Option<f64>,
}

/// A circle around a place.
#[crosstive::record]
pub struct MapCircle {
    /// Which shape this is, in events.
    pub id: String,
    /// Latitude of the middle.
    pub latitude: f64,
    /// Longitude of the middle.
    pub longitude: f64,
    /// Radius in meters.
    pub radius: f64,
    /// Color of the inside, as `#rrggbb` or `#rrggbbaa`. A light blue unless
    /// set.
    pub color: Option<String>,
    /// Color of the edge. Blue unless set.
    pub edge_color: Option<String>,
    /// Width of the edge on screen. `2` unless set; `0` draws none.
    pub edge_width: Option<f64>,
}

/// The kind of an Apple map.
#[crosstive::enumeration]
pub enum MapKindIOS {
    /// Streets, places, and names.
    Standard,
    /// Pictures taken from above.
    Satellite,
    /// Pictures taken from above, with streets and names.
    Hybrid,
    /// Streets in quiet colors, so that what the app draws stands out.
    Muted,
}

/// A marker or a shape of the app.
#[crosstive::record]
pub struct MapItem {
    /// The `id` the app gave it.
    pub id: String,
}

/// Where the user dropped a marker.
#[crosstive::record]
pub struct MapMarkerMove {
    /// The `id` of the marker.
    pub id: String,
    /// Latitude of its new place.
    pub latitude: f64,
    /// Longitude of its new place.
    pub longitude: f64,
}

/// Why a map could not be drawn.
#[crosstive::record]
pub struct MapFailure {
    /// What the map library reported.
    pub message: String,
}

/// Where a way ends.
#[crosstive::record]
pub struct MapDestination {
    /// Latitude of the place.
    pub latitude: f64,
    /// Longitude of the place.
    pub longitude: f64,
    /// The name of the place, which Apple Maps shows.
    pub name: Option<String>,
    /// How the user goes. The maps app chooses unless set.
    pub by: Option<TravelMode>,
}

/// A way to go somewhere.
#[crosstive::enumeration]
pub enum TravelMode {
    /// By car.
    Driving,
    /// On foot.
    Walking,
    /// By bus or train.
    Transit,
}

/// Why a Maps operation failed.
#[crosstive::error]
pub enum MapsError {
    /// The latitude is not between `-90` and `90`, or the longitude not
    /// between `-180` and `180`.
    InvalidInput {
        /// Which value, and why.
        message: String,
    },
    /// The app is not on screen.
    Busy,
    /// The device has no maps app and no browser.
    Unavailable,
}
