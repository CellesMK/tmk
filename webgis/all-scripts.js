/* ===== ALL SCRIPTS COMBINED ===== */

/* ===== MAIN VARIABLES AND INITIALIZATION (from app.js) ===== */
let map;
let poiMarkers = [];
let routingControl = null;
let startPoint = null;
let endPoint = null;
let isAddingMode = false;
let currentService = 'weather';
let activeServiceDisplay = null; 
let markerClusterGroup = null;
let hash = null; // Leaflet hash for URL sharing
let searchHistory = []; // Search history tracking
let searchMarker = null; // Global variable to store search result marker
let currentSearchResults = [];
let searchRequestController = null;
let activeStudyArea = null;
let activeStudyAreaLayerId = null;
let environmentalCompareState = null;
let environmentalTimePlayback = null;

// New features global variables
let favorites = []; // Store favorite locations
let favoritesAutoSaveInitialized = false;
let drawnItems = new L.FeatureGroup(); // For Leaflet Draw
let measurementPolyline = null; // For distance measurement
let isMeasuring = false; // Measurement mode flag
let measurementPoints = []; // Points for measurement

/* Tile layer that walks a list of providers when one keeps failing.
   tile.openstreetmap.org refuses requests without a Referer (WebGis.html opened as file://),
   so OSM is the last resort for "Đường phố", not the first. */
const FailoverTileLayer = L.TileLayer.extend({
    initialize(sources, options) {
        this._sources = sources;
        this._sourceIndex = 0;
        this._tileOk = 0;
        this._tileErr = 0;
        L.TileLayer.prototype.initialize.call(this, sources[0].url, { ...options, ...sources[0].options });
        this.on('tileload', () => { this._tileOk += 1; });
        this.on('tileerror', this._onTileFailure, this);
    },
    _onTileFailure() {
        this._tileErr += 1;
        // Switch only when the provider has produced nothing yet: a few bad tiles on a working server are normal
        if (this._tileOk > 0 || this._tileErr < 4 || this._sourceIndex >= this._sources.length - 1) return;
        const previous = this._sources[this._sourceIndex];
        this._sourceIndex += 1;
        const next = this._sources[this._sourceIndex];
        this._tileErr = 0;
        if (this._map?.attributionControl && previous.options.attribution) this._map.attributionControl.removeAttribution(previous.options.attribution);
        L.setOptions(this, { subdomains: 'abc', ...next.options });
        if (typeof this.options.subdomains === 'string') this.options.subdomains = this.options.subdomains.split('');
        if (this._map?.attributionControl && next.options.attribution) this._map.attributionControl.addAttribution(next.options.attribution);
        this.setUrl(next.url);
        this.fire('providerchange', { from: previous.label, to: next.label });
    },
    providerLabel() {
        return this._sources[this._sourceIndex].label;
    }
});
const OSM_ATTR = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
const BASEMAP_PROVIDERS = {
    street: [
        { label: 'CARTO Voyager', url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', options: { subdomains: 'abcd', maxNativeZoom: 20, attribution: `${OSM_ATTR} © CARTO` } },
        { label: 'Esri World Street Map', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', options: { maxNativeZoom: 19, attribution: 'Esri, HERE, Garmin, © OpenStreetMap' } },
        { label: 'OpenStreetMap', url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', options: { subdomains: 'abc', maxNativeZoom: 19, attribution: OSM_ATTR } }
    ],
    satellite: [
        { label: 'Esri World Imagery', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', options: { maxNativeZoom: 19, attribution: 'Esri, Maxar, Earthstar Geographics' } }
    ],
    terrain: [
        { label: 'OpenTopoMap', url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', options: { subdomains: 'abc', maxNativeZoom: 17, attribution: `${OSM_ATTR}, SRTM · © OpenTopoMap (CC-BY-SA)` } },
        { label: 'Esri World Topographic', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', options: { maxNativeZoom: 19, attribution: 'Esri, HERE, Garmin, USGS' } }
    ],
    light: [
        { label: 'CARTO Positron', url: 'https://{s}.basemaps.cartocdn.com/rastertiles/light_all/{z}/{x}/{y}{r}.png', options: { subdomains: 'abcd', maxNativeZoom: 20, attribution: `${OSM_ATTR} © CARTO` } },
        { label: 'Esri Light Gray', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', options: { maxNativeZoom: 16, attribution: 'Esri, HERE, Garmin' } }
    ]
};
const mapLayers = Object.fromEntries(Object.entries(BASEMAP_PROVIDERS).map(([key, sources]) =>
    [key, new FailoverTileLayer(sources, { maxZoom: 20, pane: 'basemapPane' })]));

let currentLayer = 'street';

document.addEventListener('DOMContentLoaded', () => {
    map = L.map('map', { zoomControl: false }).setView([13.7, 109.1], 7);
    L.control.zoom({ position: 'topright' }).addTo(map);
    L.control.scale({ position: 'bottomleft', metric: true, imperial: false }).addTo(map);
    map.attributionControl.setPosition('bottomleft');
    const basemapPane = map.createPane('basemapPane');
    basemapPane.style.zIndex = '200';
    mapLayers[currentLayer].addTo(map);
    
    // Đánh dấu basemap active ban đầu
    updateBasemapSelection('street');

    map.on('mousemove', (e) => {
        const latitude = document.getElementById('coord-text');
        const longitude = document.getElementById('zoom-text');
        if (latitude) latitude.innerText = `Lat: ${e.latlng.lat.toFixed(4)}`;
        if (longitude) longitude.innerText = `Lng: ${e.latlng.lng.toFixed(4)}`;
        updateMapStatus();
    });

    map.on('zoomend', () => {
        document.getElementById('zoom-level').innerText = `${map.getZoom()}`;
        updateMapStatus();
    });

    map.on('moveend', updateMapStatus);
    map.on('click', handleMapClick);
    map.on('click', event => updateMapInspector(event.latlng));
    updateMapStatus();
    
    // Tự động load thời tiết khi trang tải
    setTimeout(getWeather, 1000);
    
    // Khởi tạo Leaflet Hash cho URL sharing
    hash = new L.Hash(map);
    
    // Khởi tạo search functionality
    setupSearch();
    
    // Khởi tạo draggable cho các boxes
    initDraggable();
    
    // ===== AUTH INTEGRATION =====
    // Load favorites từ local storage
    loadFavorites();
    
    // Nếu user đã đăng nhập, load yêu thích của user đó
    if (authSystem && authSystem.currentUser) {
        authSystem.loadUserFavorites();
    }
    
    // Setup auto-save favorites khi user là logged in
    setupAutoSaveFavorites();
});

// DRAGGABLE FUNCTIONALITY
function makeDraggable(elementId, handleSelector) {
    const element = document.getElementById(elementId);
    if (!element) return;
    
    const handle = element.querySelector(handleSelector);
    if (!handle) return;
    
    let pos1 = 0, pos2 = 0, pos3 = 0, pos4 = 0;
    
    handle.addEventListener('mousedown', dragMouseDown);
    
    function dragMouseDown(e) {
        e.preventDefault();
        pos3 = e.clientX;
        pos4 = e.clientY;
        element.classList.add('dragging');
        document.addEventListener('mousemove', elementDrag);
        document.addEventListener('mouseup', closeDragElement);
    }
    
    function elementDrag(e) {
        e.preventDefault();
        pos1 = pos3 - e.clientX;
        pos2 = pos4 - e.clientY;
        pos3 = e.clientX;
        pos4 = e.clientY;
        element.style.top = (element.offsetTop - pos2) + 'px';
        element.style.left = (element.offsetLeft - pos1) + 'px';
        element.style.right = 'auto';
        element.style.bottom = 'auto';
    }
    
    function closeDragElement() {
        document.removeEventListener('mousemove', elementDrag);
        document.removeEventListener('mouseup', closeDragElement);
        element.classList.remove('dragging');
    }
}

function initMarkerCluster() {
    markerClusterGroup = L.markerClusterGroup({
        maxClusterRadius: 80,
        disableClusteringAtZoom: 18,
        iconCreateFunction: function(cluster) {
            const count = cluster.getChildCount();
            let className = 'marker-cluster';
            if (count < 10) className += ' marker-cluster-small';
            else if (count < 100) className += ' marker-cluster-medium';
            else className += ' marker-cluster-large';
            
            return new L.DivIcon({
                html: `<div><span>${count}</span></div>`,
                className: className,
                iconSize: new L.Point(40, 40)
            });
        }
    });
    map.addLayer(markerClusterGroup);
}

// ===== AUTO-SAVE FAVORITES FOR LOGGED-IN USERS =====
function setupAutoSaveFavorites() {
    if (!authSystem || favoritesAutoSaveInitialized) return;
    favoritesAutoSaveInitialized = true;

    // Nếu user đã đăng nhập, lưu yêu thích của họ mỗi lần có thay đổi
    window.addEventListener('beforeunload', () => {
        if (authSystem && authSystem.currentUser) {
            authSystem.saveFavoritesToProfile();
        }
    });
    
    // Cũng lưu khi user click vào "Đăng xuất"
    const originalLogout = authSystem.logout.bind(authSystem);
    authSystem.logout = function() {
        // Lưu yêu thích trước khi đăng xuất (để khôi phục sau nếu cần)
        saveFavorites();
        originalLogout();
    };
}

// SEARCH FUNCTIONALITY - Nominatim Geocoding
function setupSearch() {
    const searchInput = document.getElementById('search-place');
    const searchResults = document.getElementById('search-results');
    
    if (!searchInput) return;
    
    let searchTimeout;
    
    searchInput.addEventListener('input', (e) => {
        const query = e.target.value.trim();
        
        clearTimeout(searchTimeout);
        
        if (query.length < 2) {
            searchResults.style.display = 'none';
            return;
        }
        
        searchTimeout = setTimeout(() => {
            searchPlace(query);
        }, 300);
    });

    searchResults.addEventListener('click', event => {
        const button = event.target.closest('[data-search-index], [data-search-history]');
        if (!button) return;
        if (button.dataset.searchHistory !== undefined) {
            searchPlace(button.dataset.searchHistory);
            return;
        }
        const result = currentSearchResults[Number(button.dataset.searchIndex)];
        if (result) {
            window.selectSearchResult(result.lat, result.lon, result.display_name || result.name || 'Địa điểm');
        }
    });
    
    document.addEventListener('click', (e) => {
        if (!searchInput.contains(e.target) && !searchResults.contains(e.target)) {
            searchResults.style.display = 'none';
        }
    });
}

async function searchPlace(query) {
    const searchResults = document.getElementById('search-results');
    if (searchRequestController) searchRequestController.abort();
    searchRequestController = new AbortController();

    try {
        const response = await fetch(
            `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&countrycodes=vn&limit=5`,
            {
                headers: {
                    'Accept': 'application/json'
                },
                signal: searchRequestController.signal
            }
        );
        
        if (!response.ok) throw new Error('Search failed');
        
        const results = await response.json();
        
        if (results.length > 0) {
            // Add query to search history (avoid duplicates)
            if (!searchHistory.includes(query)) {
                searchHistory.unshift(query);
                if (searchHistory.length > 10) {
                    searchHistory.pop(); // Keep only last 10 searches
                }
            } else {
                // Move to front if already exists
                searchHistory = searchHistory.filter(q => q !== query);
                searchHistory.unshift(query);
            }
            showSearchResults(results);
        } else {
            currentSearchResults = [];
            const empty = document.createElement('div');
            empty.className = 'search-result-message';
            empty.textContent = 'Không tìm thấy kết quả';
            searchResults.replaceChildren(empty);
        }
        
        searchResults.style.display = 'block';
    } catch (error) {
        if (error.name === 'AbortError') return;
        console.error('Search error:', error);
        const message = document.createElement('div');
        message.className = 'search-result-message is-error';
        message.textContent = `Lỗi tìm kiếm: ${error.message || 'Không thể kết nối dịch vụ địa danh.'}`;
        searchResults.replaceChildren(message);
        searchResults.style.display = 'block';
    }
}

function showSearchResults(results) {
    const searchResults = document.getElementById('search-results');
    currentSearchResults = results;
    const content = document.createDocumentFragment();

    // Show search history if it exists
    if (searchHistory.length > 0) {
        const historyHeading = document.createElement('div');
        historyHeading.className = 'search-result-heading';
        historyHeading.textContent = 'Lịch sử tìm kiếm';
        content.appendChild(historyHeading);
        searchHistory.forEach(query => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'search-result-item';
            button.dataset.searchHistory = query;
            button.textContent = `🕐 ${query}`;
            content.appendChild(button);
        });
    }
    const resultsHeading = document.createElement('div');
    resultsHeading.className = 'search-result-heading';
    resultsHeading.textContent = 'Kết quả tìm kiếm';
    content.appendChild(resultsHeading);
    results.forEach((result, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'search-result-item';
        button.dataset.searchIndex = String(index);
        const name = document.createElement('span');
        name.className = 'search-result-name';
        name.textContent = result.name || result.display_name || 'Địa điểm';
        const address = document.createElement('span');
        address.className = 'search-result-address';
        address.textContent = result.display_name || result.address || '';
        button.append(name, address);
        content.appendChild(button);
    });
    searchResults.replaceChildren(content);
}

window.selectSearchResult = function(lat, lon, name) {
    const searchInput = document.getElementById('search-place');
    const searchResults = document.getElementById('search-results');
    
    // If lat/lon provided (from search results), create marker and zoom
    if (lat && lon) {
        const latitude = Number(lat);
        const longitude = Number(lon);
        if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
            !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
            throw new Error('Dịch vụ tìm kiếm trả về tọa độ không hợp lệ.');
        }
        // Remove previous search marker if exists
        if (searchMarker) {
            map.removeLayer(searchMarker);
        }
        
        map.flyTo([latitude, longitude], 16);
        
        searchMarker = L.circleMarker([latitude, longitude], {
            radius: 8,
            fillColor: '#667eea',
            color: '#fff',
            weight: 2.5,
            opacity: 1,
            fillOpacity: 0.9
        }).addTo(map);
        
        const popupHTML = createCustomPopup(name, '🔍', 
            `<strong>Tọa độ:</strong> ${lat}, ${lon}`, true);
        
        searchMarker.bindPopup(popupHTML, { 
            maxWidth: 280,
            className: 'custom-marker-popup'
        });
        
        const tooltip = document.createElement('span');
        tooltip.textContent = `🔍 ${name}`;
        searchMarker.bindTooltip(tooltip, {
            permanent: true,
            direction: 'top',
            offset: [0, -15],
            className: 'marker-tooltip'
        });
        searchMarker.on('popupopen', event => {
            const button = event.popup.getElement()?.querySelector('.popup-remove-search');
            if (button) button.addEventListener('click', window.removeSearchMarker, { once: true });
        });
        
        searchMarker.on('mouseover', function() {
            this.setRadius(12);
            this.setStyle({ weight: 3 });
        });
        searchMarker.on('mouseout', function() {
            this.setRadius(8);
            this.setStyle({ weight: 2.5 });
        });
        
        searchMarker.openPopup();
        
        // Reset to normal mode if in adding mode
        if (isAddingMode) {
            toggleAddPOI();
        }
        
        // Update FAB button for favorites
        const favoriteButton = document.getElementById('favorite-current-btn');
        if (favoriteButton) favoriteButton.disabled = false;
    }
    
    searchInput.value = '';
    searchResults.style.display = 'none';
    searchResults.innerHTML = '';
};

window.removeSearchMarker = function() {
    if (searchMarker) {
        map.removeLayer(searchMarker);
        searchMarker = null;
        
        // Reset FAB button to normal
        const fab = document.getElementById('fab-main-btn');
        fab.style.background = '';
        fab.title = 'Thêm địa điểm';
        const favoriteButton = document.getElementById('favorite-current-btn');
        if (favoriteButton) favoriteButton.disabled = true;
    }
};

function initDraggable() {
    makeDraggable('routing-dashboard', '.routing-header');
    makeDraggable('route-steps-panel', '.route-steps-header');
    makeDraggable('coord-display', '.coord-header');
    makeDraggable('routing-legend', '.legend-header');
}

function updateBasemapSelection(layerName) {
    document.querySelectorAll('.basemap-option').forEach(opt => {
        opt.classList.remove('active');
    });
    const selector = `[data-layer="${layerName}"]`;
    const tab = document.querySelector(selector);
    if (tab) {
        tab.classList.add('active');
    }
}

function toggleLayer(layerName) {
    const managedBasemap = environmentalOverlays.find(config =>
        config.role === 'basemap' && config.basemapKey === layerName);
    if (managedBasemap && window.LayerManager) {
        window.LayerManager.toggle(managedBasemap.id, true);
        return;
    }
    if (!mapLayers[layerName]) return;
    if (mapLayers[currentLayer]) {
        map.removeLayer(mapLayers[currentLayer]);
    }
    mapLayers[layerName].addTo(map);
    currentLayer = layerName;
    updateBasemapSelection(layerName);
    updateMapStatus();
}

// CHUYỂN GIỮA CÁC TAB CHÍNH
window.switchMainTab = function(tabName) {
    // Update tab UI
    document.querySelectorAll('.main-tab').forEach(tab => {
        tab.classList.remove('active');
    });
    document.querySelector(`[data-tab="${tabName}"]`).classList.add('active');
    
    // Update content
    document.querySelectorAll('.tab-content').forEach(content => {
        content.classList.remove('active');
    });
    document.getElementById(`tab-${tabName}`).classList.add('active');
    if (tabName === 'layers') {
        window.setTimeout(() => map.invalidateSize(), 0);
    }
    
    // Clear single click marker when switching to routing tab
    if (tabName === 'routing' && singleClickMarker) {
        map.removeLayer(singleClickMarker);
        singleClickMarker = null;
    }
};
window.switchService = function(service) {
    // Nếu click vào service đã active, ẩn nó
    if (activeServiceDisplay === service) {
        clearPOI();
        document.querySelectorAll('.service-tab').forEach(tab => {
            tab.classList.remove('active');
        });
        document.querySelector(`[data-service="${service}"]`).classList.remove('active');
        document.getElementById('service-info').innerHTML = '<p style="text-align: center; color: #999; font-size: 12px;">Chọn một dịch vụ ở trên</p>';
        activeServiceDisplay = null;
        return;
    }
    
    // Nếu click vào service khác, hiển thị nó
    currentService = service;
    activeServiceDisplay = service;
    
    // Update tab UI
    document.querySelectorAll('.service-tab').forEach(tab => {
        tab.classList.remove('active');
    });
    document.querySelector(`[data-service="${service}"]`).classList.add('active');
    
    // Thực thi dịch vụ
    switch(service) {
        case 'weather':
            getWeather();
            break;
        case 'gas':
            showGasStations();
            break;
        case 'hospital':
            showHospitals();
            break;
        case 'university':
            showUniversities();
            break;
        case 'restaurant':
            showRestaurants();
            break;
    }
};

function createSafeMarkupFragment(htmlContent) {
    const source = new DOMParser().parseFromString(`<div>${htmlContent}</div>`, 'text/html').body.firstElementChild;
    const allowedTags = new Set(['DIV', 'STRONG', 'SPAN', 'BR', 'SMALL', 'P', 'EM', 'B']);
    const copySafeNode = node => {
        if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.textContent || '');
        if (!(node instanceof Element)) return document.createTextNode('');
        if (!allowedTags.has(node.tagName)) return document.createTextNode(node.textContent || '');
        const safe = document.createElement(node.tagName.toLowerCase());
        if (node.classList.length) safe.className = [...node.classList].filter(name => /^[a-z0-9_-]+$/i.test(name)).join(' ');
        node.childNodes.forEach(child => safe.appendChild(copySafeNode(child)));
        return safe;
    };
    const fragment = document.createDocumentFragment();
    if (source) source.childNodes.forEach(child => fragment.appendChild(copySafeNode(child)));
    return fragment;
}

function printInfo(htmlContent) {
    // Đoán destination dựa vào content
    let target = 'service-info';
    if (htmlContent.includes('Vị trí hiện tại') || htmlContent.includes('Vị Trí')) {
        target = 'location-info';
    } else if (htmlContent.includes('Tọa độ')) {
        target = 'routing-info';
    }
    const element = document.getElementById(target);
    if (element) {
        element.replaceChildren(createSafeMarkupFragment(htmlContent));
    }
}

function clearPOI() {
    poiMarkers.forEach(marker => map.removeLayer(marker));
    poiMarkers = [];
    
    // Also clear single click marker if outside routing tab
    if (singleClickMarker) {
        map.removeLayer(singleClickMarker);
        singleClickMarker = null;
    }
}

// ĐÓNG ROUTING DASHBOARD
window.closeRoutingDashboard = function() {
    document.getElementById('routing-dashboard').classList.remove('show');
};

window.closeRouteStepsPanel = function() {
    document.getElementById('route-steps-panel').classList.remove('show');
};

window.closeRoutingLegend = function() {
    document.getElementById('routing-legend').style.display = 'none';
};

function renderRouteStepsInPanel() {
    const panel = document.getElementById('route-steps-panel');
    const content = document.getElementById('route-steps-content');
    if (!panel || !content || !routingControl || !routingControl.getContainer) return;

    const controlContainer = routingControl.getContainer();
    if (!controlContainer) return;

    controlContainer.classList.add('route-steps-itinerary');
    content.innerHTML = '';
    content.appendChild(controlContainer);
    panel.classList.add('show');
}

// TẠO CUSTOM POPUP HỘP THÔNG TIN
function createCustomPopup(title, icon, details, showDeleteBtn = false) {
    const source = new DOMParser().parseFromString(`<div>${details}</div>`, 'text/html').body.firstElementChild;
    const copySafeNode = node => {
        if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.textContent || '');
        if (!(node instanceof Element)) return document.createTextNode('');
        const allowedTags = new Set(['DIV', 'STRONG', 'SPAN', 'BR', 'SMALL', 'P', 'EM', 'B']);
        if (!allowedTags.has(node.tagName)) return document.createTextNode(node.textContent || '');
        const safe = document.createElement(node.tagName.toLowerCase());
        if (node.classList.length) safe.className = [...node.classList].filter(name => /^[a-z0-9_-]+$/i.test(name)).join(' ');
        node.childNodes.forEach(child => safe.appendChild(copySafeNode(child)));
        return safe;
    };
    const container = document.createElement('div');
    container.className = 'custom-popup';
    const heading = document.createElement('div');
    heading.className = 'custom-popup-title';
    const iconNode = document.createElement('span');
    iconNode.textContent = icon;
    const titleNode = document.createElement('strong');
    titleNode.textContent = title;
    heading.append(iconNode, titleNode);
    const content = document.createElement('div');
    content.className = 'custom-popup-content';
    if (source) source.childNodes.forEach(node => content.appendChild(copySafeNode(node)));
    container.append(heading, content);
    if (showDeleteBtn) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'popup-remove-search';
        button.textContent = 'Ẩn điểm tìm kiếm';
        container.appendChild(button);
    }
    return container.outerHTML;
}

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[ch]));
}

function addMarker(lat, lng, name, iconHtml, color, details = '') {
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        console.error("Lỗi: Tọa độ không hợp lệ về mặt hình học.");
        return;
    }
    
    const marker = L.circleMarker([lat, lng], {
        radius: 8, 
        fillColor: color, 
        color: '#fff', 
        weight: 2.5, 
        opacity: 1, 
        fillOpacity: 0.9
    });
    
    // Thêm trực tiếp vào map
    marker.addTo(map);
    
    // Tạo popup tùy chỉnh
    const popupHTML = createCustomPopup(name, iconHtml, details);
    marker.bindPopup(popupHTML, { 
        maxWidth: 280,
        className: 'custom-marker-popup'
    });
    
    // Thêm tooltip hiển thị tên địa điểm
    marker.bindTooltip(`<strong>${iconHtml} ${escapeHtml(name)}</strong>`, {
        permanent: true,
        direction: 'top',
        offset: [0, -15],
        className: 'marker-tooltip'
    });
    
    // Sự kiện hover
    marker.on('mouseover', function() {
        this.setRadius(12);
        this.setStyle({ weight: 3 });
    });
    marker.on('mouseout', function() {
        this.setRadius(8);
        this.setStyle({ weight: 2.5 });
    });
    
    poiMarkers.push(marker);
}

// CHỨC NĂNG THÊM ĐIỂM
window.toggleAddPOI = function() {
    isAddingMode = !isAddingMode;
    const btn = document.getElementById('fab-main-btn');
    const map_elem = document.getElementById('map');
    
    // Visual state comes from the design-system class, not inline gradients
    btn.classList.toggle('is-armed', isAddingMode);
    btn.style.background = '';
    if (isAddingMode) {
        map_elem.style.cursor = 'crosshair';
        printInfo("<strong>📌 Chế độ thêm điểm</strong><br>Bấm một vị trí trên bản đồ, rồi điền phiếu điểm khảo sát.");
    } else {
        map_elem.style.cursor = '';
    }
};

let singleClickMarker = null; // Track single click marker outside routing

/* Field-survey point form (replaces two blocking prompt() dialogs) */
const POI_TYPES = [
    { key: 'water', label: 'Điểm quan trắc nước', icon: '💧', color: '#2f80c0' },
    { key: 'soil', label: 'Điểm lấy mẫu đất / trầm tích', icon: '🟫', color: '#9a6b3f' },
    { key: 'pollution', label: 'Nguồn xả thải / ô nhiễm', icon: '⚠️', color: '#d64545' },
    { key: 'hazard', label: 'Sạt lở / xói lở bờ', icon: '⛰️', color: '#c47f17' },
    { key: 'eco', label: 'Điểm sinh thái (rừng, RNM…)', icon: '🌿', color: '#2f9e5b' },
    { key: 'other', label: 'Khác', icon: '📍', color: '#56707a' }
];
function openPoiForm(latlng) {
    const form = document.createElement('form');
    form.className = 'poi-form';
    form.innerHTML = `<strong>Thêm điểm khảo sát</strong>
        <label>Tên điểm<input name="name" required maxlength="80" placeholder="VD: Cửa sông Hà Thanh"></label>
        <label>Loại điểm<select name="type">${POI_TYPES.map(t => `<option value="${t.key}">${t.icon} ${t.label}</option>`).join('')}</select></label>
        <label>Ghi chú<textarea name="note" rows="2" maxlength="300" placeholder="Hiện trạng, thời điểm quan sát…"></textarea></label>
        <small>${latlng.lat.toFixed(5)}, ${latlng.lng.toFixed(5)}</small>
        <div class="poi-form-actions"><button type="submit" class="environment-small-btn is-primary">Lưu điểm</button><button type="button" class="environment-small-btn" data-cancel>Hủy</button></div>`;
    const popup = L.popup({ className: 'custom-marker-popup', maxWidth: 300, closeOnClick: false }).setLatLng(latlng).setContent(form).openOn(map);
    const finish = () => { if (isAddingMode) toggleAddPOI(); };
    popup.on('remove', finish);
    form.querySelector('[data-cancel]').addEventListener('click', () => map.closePopup(popup));
    form.addEventListener('submit', event => {
        event.preventDefault();
        const name = form.elements.name.value.trim();
        if (!name) return;
        const type = POI_TYPES.find(t => t.key === form.elements.type.value) || POI_TYPES[POI_TYPES.length - 1];
        const note = form.elements.note.value.trim();
        map.closePopup(popup);
        addMarker(latlng.lat, latlng.lng, name, type.icon, type.color,
            `<strong>Loại:</strong> ${escapeHtml(type.label)}<br>${note ? `<strong>Ghi chú:</strong> ${escapeHtml(note)}<br>` : ''}<strong>Tọa độ:</strong> ${latlng.lat.toFixed(5)}, ${latlng.lng.toFixed(5)}`);
        printInfo(`✅ Đã thêm: <strong>${escapeHtml(name)}</strong>`);
    });
    setTimeout(() => form.elements.name.focus({ preventScroll: true }), 300);
}

function handleMapClick(e) {
    if (isMeasuring || currentDrawMode || (typeof pointAnalysisArmed !== 'undefined' && pointAnalysisArmed) ||
        (typeof mapToolState !== 'undefined' && (mapToolState.profile || mapToolState.coordPick || mapToolState.climatePick))) return;
    // Kiểm tra xem có đang trong tab "Chỉ Đường" không
    const isRoutingTab = document.getElementById('tab-routing').classList.contains('active');
    
    if (isAddingMode) {
        openPoiForm(e.latlng);
        return;
    }

    // Xử lý routing trong tab "Chỉ Đường"
    if (isRoutingTab) {
        if (!startPoint) {
            startPoint = e.latlng;
            document.getElementById('start-location').value = `${startPoint.lat.toFixed(4)}, ${startPoint.lng.toFixed(4)}`;
            addMarker(startPoint.lat, startPoint.lng, "Điểm Đi", "A", "#34a853", `<strong>Tọa độ:</strong> ${startPoint.lat.toFixed(4)}, ${startPoint.lng.toFixed(4)}`);
        } else if (!endPoint) {
            endPoint = e.latlng;
            document.getElementById('end-location').value = `${endPoint.lat.toFixed(4)}, ${endPoint.lng.toFixed(4)}`;
            addMarker(endPoint.lat, endPoint.lng, "Điểm Đến", "B", "#ea4335", `<strong>Tọa độ:</strong> ${endPoint.lat.toFixed(4)}, ${endPoint.lng.toFixed(4)}`);
        } else {
            startPoint = e.latlng;
            endPoint = null;
            document.getElementById('start-location').value = `${startPoint.lat.toFixed(4)}, ${startPoint.lng.toFixed(4)}`;
            document.getElementById('end-location').value = "";
            clearPOI();
            if(routingControl) map.removeControl(routingControl);
            addMarker(startPoint.lat, startPoint.lng, "Điểm Đi", "A", "#34a853", `<strong>Tọa độ:</strong> ${startPoint.lat.toFixed(4)}, ${startPoint.lng.toFixed(4)}`);
        }
        return;
    }

    // Ngoài routing tab: bảng "Thông tin điểm" (v3) hiển thị tọa độ và giá trị lớp, không thả marker riêng
    if (typeof showIdentify === 'function') return;
    if (singleClickMarker) {
        map.removeLayer(singleClickMarker);
    }
    
    // Thêm marker mới
    const details = `<strong>📍 Vị Trí</strong><br><strong>Tọa độ:</strong> ${e.latlng.lat.toFixed(5)}, ${e.latlng.lng.toFixed(5)}`;
    const marker = L.circleMarker([e.latlng.lat, e.latlng.lng], {
        radius: 8, 
        fillColor: '#667eea', 
        color: '#fff', 
        weight: 2.5, 
        opacity: 1, 
        fillOpacity: 0.9
    }).addTo(map);
    
    const popupHTML = createCustomPopup("Vị Trí", "📍", details);
    marker.bindPopup(popupHTML, { 
        maxWidth: 280,
        className: 'custom-marker-popup'
    });
    
    marker.bindTooltip(`<strong>Vị Trí Clicked</strong>`, {
        permanent: true,
        direction: 'top',
        offset: [0, -15],
        className: 'marker-tooltip'
    });
    
    marker.on('mouseover', function() {
        this.setRadius(12);
        this.setStyle({ weight: 3 });
    });
    marker.on('mouseout', function() {
        this.setRadius(8);
        this.setStyle({ weight: 2.5 });
    });
    
    singleClickMarker = marker;
}

// CÁC HÀM DỊCH VỤ & API
function geoLocate() {
    if (!navigator.geolocation) return alert("Trình duyệt không hỗ trợ GPS");
    printInfo("Đang tìm vị trí của bạn...");
    navigator.geolocation.getCurrentPosition(
        (pos) => {
            map.flyTo([pos.coords.latitude, pos.coords.longitude], 15);
            addMarker(pos.coords.latitude, pos.coords.longitude, "Vị Trí Của Bạn", "📍", "#4285F4", 
                `<strong>Tọa độ:</strong> ${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}<br>
                 <strong>Độ chính xác:</strong> ±${pos.coords.accuracy.toFixed(0)}m`);
            
            // Ghi vào location-info
            document.getElementById('location-info').innerHTML = `
                <strong>✅ Vị Trí Hiện Tại</strong><br><br>
                <strong>📍 Tọa độ:</strong><br>${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}<br><br>
                <strong>🎯 Độ Chính Xác:</strong><br>±${pos.coords.accuracy.toFixed(0)}m<br><br>
                <strong>🛰️ Altitude:</strong><br>${pos.coords.altitude ? pos.coords.altitude.toFixed(2) + 'm' : 'Không có'}
            `;
        },
        (err) => printInfo("❌ Lỗi GPS: Vui lòng cho phép quyền truy cập vị trí.")
    );
}

// TÍNH TOÁN TÁC ĐỘNG CỦA KẸT XE VÀ ĐÈN GIAO THÔNG
function calculateRoute() {
    if (!startPoint || !endPoint) return alert("Vui lòng click lên bản đồ để chọn đủ điểm Đi và Đến.");
    printInfo("🔄 Đang tính toán đường đi...");
    if (routingControl) map.removeControl(routingControl);
    
    // Update dashboard
    document.getElementById('routing-start').textContent = `${startPoint.lat.toFixed(4)}, ${startPoint.lng.toFixed(4)}`;
    document.getElementById('routing-end').textContent = `${endPoint.lat.toFixed(4)}, ${endPoint.lng.toFixed(4)}`;
    document.getElementById('routing-dashboard').classList.add('show');
    document.getElementById('route-steps-content').innerHTML = '<p class="route-steps-placeholder">Đang tải chi tiết đường đi...</p>';
    document.getElementById('route-steps-panel').classList.add('show');
    
    routingControl = L.Routing.control({
        waypoints: [ L.latLng(startPoint.lat, startPoint.lng), L.latLng(endPoint.lat, endPoint.lng) ],
        routeWhileDragging: false, show: false
    }).addTo(map);

    renderRouteStepsInPanel();

    routingControl.on('routesfound', function(e) {
        const route = e.routes[0];
        const distance = (route.summary.totalDistance / 1000).toFixed(2);
        const estimatedTime = Math.round(route.summary.totalTime / 60);
        
        // Update dashboard
        document.getElementById('routing-distance').textContent = `${distance} km`;
        document.getElementById('routing-time').textContent = `${estimatedTime} phút · ước tính`;
        const routeInfo = document.getElementById('routing-info');
        routeInfo.replaceChildren();
        const routeSummary = document.createElement('p');
        routeSummary.textContent = `Quãng đường ${distance} km · thời gian ước tính ${estimatedTime} phút (không bao gồm dữ liệu giao thông trực tiếp).`;
        routeInfo.appendChild(routeSummary);
        renderRouteStepsInPanel();
        printInfo(`<strong>🧭 Kết quả tìm đường</strong><br><strong>📏 Quãng đường:</strong> ${distance} km<br><strong>⏱️ Thời gian ước tính:</strong> ${estimatedTime} phút<br><small>Không bao gồm giao thông trực tiếp.</small>`);
    });

    routingControl.on('routingerror', function() {
        document.getElementById('routing-info').innerHTML = `<strong>❌ Không thể tính tuyến đường</strong><br>Vui lòng chọn lại điểm đi/điểm đến hoặc thử lại sau.`;
        document.getElementById('route-steps-content').innerHTML = '<p class="route-steps-placeholder">Không thể tải chi tiết từng bước cho tuyến đường này.</p>';
    });
}

async function getWeather() {
    const center = map.getCenter();
    try {
        const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${center.lat}&longitude=${center.lng}&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,apparent_temperature&temperature_unit=celsius&timezone=auto`);
        if (!res.ok) throw new Error(`Open-Meteo trả về HTTP ${res.status}.`);
        const data = await res.json();
        const current = data.current;
        if (!current) throw new Error('Phản hồi thời tiết không có dữ liệu hiện tại.');
        
        const weatherMap = {
            0: '☀️ Nhiều mây',
            1: '🌤️ Hơi mây',
            2: '⛅ Nhiều mây',
            3: '☁️ Quá mây',
            45: '🌫️ Sương mù',
            48: '🌫️ Sương mù kết tinh',
            51: '🌦️ Mưa nhẹ',
            53: '🌧️ Mưa vừa',
            55: '⛈️ Mưa nặng',
            61: '🌧️ Mưa nhẹ',
            63: '🌧️ Mưa vừa',
            65: '⛈️ Mưa nặng',
            71: '❄️ Tuyết nhẹ',
            73: '❄️ Tuyết vừa',
            75: '❄️ Tuyết nặng',
            77: '❄️ Hạt tuyết',
            80: '🌧️ Cơn mưa nhẹ',
            81: '⛈️ Cơn mưa vừa',
            82: '⚡ Cơn mưa nặng',
            85: '❄️ Mưa tuyết nhẹ',
            86: '❄️ Mưa tuyết nặng',
            95: '⛈️ Cơn bão',
            96: '⚡ Cơn bão kèm mưa đá',
            99: '⚡ Cơn bão kèm mưa đá nặng'
        };
        
        const weatherText = weatherMap[current.weather_code] || '🌤️ Không biết';
        const serviceInfo = document.getElementById('service-info');
        if (!serviceInfo) return;
        const heading = document.createElement('strong');
        heading.textContent = '🌍 Thời tiết hiện tại · Open-Meteo';
        const metrics = [
            ['Tọa độ', `${center.lat.toFixed(4)}, ${center.lng.toFixed(4)}`],
            ['Nhiệt độ', `${current.temperature_2m ?? 'N/A'} °C`],
            ['Cảm giác', `${current.apparent_temperature ?? 'N/A'} °C`],
            ['Tình trạng', weatherText],
            ['Độ ẩm', `${current.relative_humidity_2m ?? 'N/A'}%`],
            ['Gió', `${current.wind_speed_10m ?? 'N/A'} m/s`]
        ];
        const content = document.createDocumentFragment();
        content.appendChild(heading);
        metrics.forEach(([label, value]) => {
            const row = document.createElement('p');
            const key = document.createElement('strong');
            key.textContent = `${label}: `;
            row.append(key, document.createTextNode(String(value)));
            content.appendChild(row);
        });
        serviceInfo.replaceChildren(content);
    } catch (error) {
        console.error('Weather request failed:', error);
        const serviceInfo = document.getElementById('service-info');
        if (serviceInfo) serviceInfo.textContent = `Không tải được dữ liệu thời tiết: ${error.message || error}`;
    }
}

// HÀM HIỂN THỊ DANH SÁCH ĐIỂM
function showPOI(dataList, icon, color, title) {
    clearPOI();
    let html = `<strong>${icon} ${title}</strong><br><br>`;
    dataList.forEach((item, index) => {
        addMarker(item.lat, item.lng, item.name, icon, color, 
            `<strong>Địa chỉ:</strong> ${escapeHtml(item.name)}<br>
             <strong>Tọa độ:</strong> ${item.lat.toFixed(4)}, ${item.lng.toFixed(4)}`);
        html += `${index + 1}. <strong>${escapeHtml(item.name)}</strong><br>`;
    });
    document.getElementById('service-info').innerHTML = html;
    map.setView([dataList[0].lat, dataList[0].lng], 13);
}

window.showUniversities = function() {
    const unis = [
        { name: 'Đại Học Bách Khoa', lat: 10.7734, lng: 106.6597 },
        { name: 'ĐH Khoa Học Tự Nhiên', lat: 10.7628, lng: 106.6825 },
        { name: 'ĐH Sư Phạm Kỹ Thuật', lat: 10.8507, lng: 106.7719 },
        { name: 'ĐH Kinh Tế TP.HCM', lat: 10.7828, lng: 106.6925 },
        { name: 'ĐH Giao Thông Vận Tải', lat: 10.8458, lng: 106.7944 },
        { name: 'ĐH Y Dược TP.HCM', lat: 10.7548, lng: 106.6631 },
        { name: 'ĐH Ngân Hàng', lat: 10.8576, lng: 106.7621 }
    ];
    showPOI(unis, '🎓', '#8e44ad', 'Trường Đại Học');
};

window.showHospitals = function() {
    const hospitals = [
        { name: 'Bệnh Viện Chợ Rẫy', lat: 10.7662, lng: 106.6949 },
        { name: 'Bệnh Viện Từ Dũ', lat: 10.7540, lng: 106.7050 },
        { name: 'Bệnh Viện 115', lat: 10.7770, lng: 106.6660 },
        { name: 'Bệnh Viện Nhi Đồng 1', lat: 10.7651, lng: 106.6661 },
        { name: 'Bệnh Viện Bình Dân', lat: 10.7735, lng: 106.6781 },
        { name: 'Bệnh Viện Hùng Vương', lat: 10.7562, lng: 106.6620 },
        { name: 'Bệnh Viện Mắt', lat: 10.7818, lng: 106.6872 }
    ];
    showPOI(hospitals, '🏥', '#51cf66', 'Bệnh Viện');
};

window.showRestaurants = function() {
    const restaurants = [
        { name: 'Cơm Niêu Sài Gòn', lat: 10.7761, lng: 106.6823 },
        { name: 'Pizza 4P\'s', lat: 10.7795, lng: 106.7011 },
        { name: 'Haidilao Bitexco', lat: 10.7716, lng: 106.7044 },
        { name: 'Phở Hòa Pasteur', lat: 10.7891, lng: 106.6896 },
        { name: 'Dim Tu Tac', lat: 10.7618, lng: 106.6812 },
        { name: 'San Fu Lou', lat: 10.7725, lng: 106.6974 },
        { name: 'Kichi Kichi', lat: 10.7961, lng: 106.6923 }
    ];
    showPOI(restaurants, '🍽️', '#e67e22', 'Nhà Hàng');
};

window.showGasStations = function() {
    const gas = [
        { name: 'Petrolimex Điện Biên Phủ', lat: 10.7834, lng: 106.6997 },
        { name: 'PVOIL Nguyễn Văn Cừ', lat: 10.7590, lng: 106.6820 },
        { name: 'Comeco Ngã Tư Hàng Xanh', lat: 10.8015, lng: 106.7111 },
        { name: 'Comeco Cách Mạng Tháng 8', lat: 10.7856, lng: 106.6682 },
        { name: 'Petrolimex Hai Bà Trưng', lat: 10.7885, lng: 106.6948 },
        { name: 'Saigon Petro An Sương', lat: 10.8406, lng: 106.6158 },
        { name: 'Mipec Trường Chinh', lat: 10.8123, lng: 106.6345 }
    ];
    showPOI(gas, '⛽', '#ff6b6b', 'Trạm Xăng');
};

window.showTrafficTime = function() {
    const panel = document.getElementById('service-info');
    if (panel) panel.textContent = 'Ứng dụng chưa kết nối nguồn giao thông thời gian thực; không có cơ sở để đưa ra mật độ hay thời gian theo từng tuyến.';
};

window.showTraffic = function() {
    window.showTrafficTime();
};
/* ===== AUTHENTICATION SYSTEM (from auth.js) ===== */

class AuthSystem {
    constructor() {
        this.currentUser = null;
        this.init();
    }

    init() {
        this.loadUser();
        this.setupAuthUI();
    }

    hashPassword(password) {
        let hash = 0;
        for (let i = 0; i < password.length; i++) {
            const char = password.charCodeAt(i);
            hash = ((hash << 5) - hash) + char;
            hash = hash & hash;
        }
        return Math.abs(hash).toString(16);
    }

    getAllUsers() {
        const users = localStorage.getItem('webgis_users');
        return users ? JSON.parse(users) : [];
    }

    saveUsers(users) {
        localStorage.setItem('webgis_users', JSON.stringify(users));
    }

    register(email, password, fullName) {
        if (!email || !password || !fullName) {
            return { success: false, message: 'Vui lòng điền đầy đủ thông tin' };
        }

        if (password.length < 6) {
            return { success: false, message: 'Mật khẩu phải có ít nhất 6 ký tự' };
        }

        if (!this.validateEmail(email)) {
            return { success: false, message: 'Email không hợp lệ' };
        }

        const users = this.getAllUsers();
        
        if (users.find(u => u.email === email)) {
            return { success: false, message: 'Email này đã được đăng ký' };
        }

        const newUser = {
            id: Date.now().toString(),
            email: email,
            password: this.hashPassword(password),
            fullName: fullName,
            createdAt: new Date().toISOString(),
            favorites: [],
            settings: {
                theme: 'light',
                notifications: true
            }
        };

        users.push(newUser);
        this.saveUsers(users);

        return { success: true, message: 'Đăng ký thành công! Vui lòng đăng nhập.' };
    }

    login(email, password) {
        if (!email || !password) {
            return { success: false, message: 'Vui lòng nhập email và mật khẩu' };
        }

        const users = this.getAllUsers();
        const user = users.find(u => u.email === email);

        if (!user) {
            return { success: false, message: 'Email không tồn tại' };
        }

        if (user.password !== this.hashPassword(password)) {
            return { success: false, message: 'Mật khẩu không chính xác' };
        }

        this.currentUser = { ...user };
        delete this.currentUser.password;
        
        localStorage.setItem('webgis_currentUser', JSON.stringify(this.currentUser));
        localStorage.setItem('webgis_sessionTime', Date.now().toString());

        return { success: true, message: 'Đăng nhập thành công!' };
    }

    logout() {
        this.currentUser = null;
        localStorage.removeItem('webgis_currentUser');
        localStorage.removeItem('webgis_sessionTime');
        this.closeAllModals();
        this.refreshAuthUI();
    }

    loadUser() {
        const sessionTime = localStorage.getItem('webgis_sessionTime');
        const user = localStorage.getItem('webgis_currentUser');

        if (!user || !sessionTime) {
            return;
        }

        const now = Date.now();
        const sessionStart = Number(sessionTime);
        if (!Number.isFinite(sessionStart) || now - sessionStart > 24 * 60 * 60 * 1000) {
            this.logout();
            return;
        }

        try {
            this.currentUser = JSON.parse(user);
        } catch (error) {
            console.error('Stored local demo session is invalid:', error);
            this.logout();
        }
    }

    validateEmail(email) {
        const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        return re.test(email);
    }

    updateProfile(fullName, email) {
        if (!this.currentUser) {
            return { success: false, message: 'Không có người dùng đăng nhập' };
        }

        const users = this.getAllUsers();
        const userIndex = users.findIndex(u => u.email === this.currentUser.email);

        if (userIndex === -1) {
            return { success: false, message: 'Không tìm thấy tài khoản' };
        }

        users[userIndex].fullName = fullName;
        this.saveUsers(users);

        this.currentUser.fullName = fullName;
        localStorage.setItem('webgis_currentUser', JSON.stringify(this.currentUser));

        return { success: true, message: 'Cập nhật hồ sơ thành công!' };
    }

    changePassword(oldPassword, newPassword, confirmPassword) {
        if (!this.currentUser) {
            return { success: false, message: 'Không có người dùng đăng nhập' };
        }

        if (newPassword !== confirmPassword) {
            return { success: false, message: 'Mật khẩu xác nhận không trùng khớp' };
        }

        if (newPassword.length < 6) {
            return { success: false, message: 'Mật khẩu mới phải có ít nhất 6 ký tự' };
        }

        const users = this.getAllUsers();
        const user = users.find(u => u.email === this.currentUser.email);

        if (!user || user.password !== this.hashPassword(oldPassword)) {
            return { success: false, message: 'Mật khẩu cũ không chính xác' };
        }

        user.password = this.hashPassword(newPassword);
        this.saveUsers(users);

        return { success: true, message: 'Đổi mật khẩu thành công!' };
    }

    setupAuthUI() {
        this.refreshAuthUI();
        this.setupEventListeners();
    }

    refreshAuthUI() {
        const authNav = document.getElementById('auth-nav');
        if (!authNav) return;

        const container = document.createElement('div');
        if (this.currentUser) {
            container.className = 'user-info';
            const name = document.createElement('span');
            name.className = 'user-name';
            name.textContent = `👤 ${this.currentUser.fullName}`;
            const profile = document.createElement('button');
            profile.type = 'button';
            profile.className = 'auth-btn auth-btn-secondary';
            profile.textContent = 'Hồ sơ';
            profile.addEventListener('click', () => this.openProfileModal());
            const logout = document.createElement('button');
            logout.type = 'button';
            logout.className = 'auth-btn auth-btn-logout';
            logout.textContent = 'Đăng xuất';
            logout.addEventListener('click', () => this.logout());
            container.append(name, profile, logout);
        } else {
            container.className = 'auth-buttons';
            const login = document.createElement('button');
            login.type = 'button';
            login.className = 'auth-btn auth-btn-login';
            login.textContent = 'Đăng nhập';
            login.addEventListener('click', () => this.openLoginModal());
            const register = document.createElement('button');
            register.type = 'button';
            register.className = 'auth-btn auth-btn-register';
            register.textContent = 'Đăng ký';
            register.addEventListener('click', () => this.openRegisterModal());
            container.append(login, register);
        }
        authNav.replaceChildren(container);
    }

    openLoginModal() {
        this.hideAllModals();
        document.getElementById('login-modal').style.display = 'flex';
    }

    openRegisterModal() {
        this.hideAllModals();
        document.getElementById('register-modal').style.display = 'flex';
    }

    openProfileModal() {
        if (!this.currentUser) {
            alert('Vui lòng đăng nhập trước');
            return;
        }
        this.hideAllModals();
        this.loadProfileData();
        document.getElementById('profile-modal').style.display = 'flex';
    }

    hideAllModals() {
        document.getElementById('login-modal').style.display = 'none';
        document.getElementById('register-modal').style.display = 'none';
        document.getElementById('profile-modal').style.display = 'none';
    }

    closeAllModals() {
        this.hideAllModals();
    }

    loadProfileData() {
        if (!this.currentUser) return;

        document.getElementById('profile-fullname').value = this.currentUser.fullName;
        document.getElementById('profile-email').value = this.currentUser.email;
        document.getElementById('profile-created').textContent = new Date(this.currentUser.createdAt).toLocaleDateString('vi-VN');
    }

    setupEventListeners() {
        const loginForm = document.getElementById('login-form');
        if (loginForm) {
            loginForm.addEventListener('submit', (e) => this.handleLogin(e));
        }

        const registerForm = document.getElementById('register-form');
        if (registerForm) {
            registerForm.addEventListener('submit', (e) => this.handleRegister(e));
        }

        const profileForm = document.getElementById('profile-form');
        if (profileForm) {
            profileForm.addEventListener('submit', (e) => this.handleProfileUpdate(e));
        }

        const passwordForm = document.getElementById('password-form');
        if (passwordForm) {
            passwordForm.addEventListener('submit', (e) => this.handlePasswordChange(e));
        }

        window.addEventListener('click', (e) => {
            const loginModal = document.getElementById('login-modal');
            const registerModal = document.getElementById('register-modal');
            const profileModal = document.getElementById('profile-modal');

            if (e.target === loginModal) loginModal.style.display = 'none';
            if (e.target === registerModal) registerModal.style.display = 'none';
            if (e.target === profileModal) profileModal.style.display = 'none';
        });
    }

    handleLogin(e) {
        e.preventDefault();
        const email = document.getElementById('login-email').value;
        const password = document.getElementById('login-password').value;

        const result = this.login(email, password);

        if (result.success) {
            alert(result.message);
            this.hideAllModals();
            this.refreshAuthUI();
        } else {
            alert(result.message);
        }
    }

    handleRegister(e) {
        e.preventDefault();
        const email = document.getElementById('register-email').value;
        const password = document.getElementById('register-password').value;
        const confirmPassword = document.getElementById('register-confirm-password').value;
        const fullName = document.getElementById('register-fullname').value;

        if (password !== confirmPassword) {
            alert('Mật khẩu xác nhận không trùng khớp');
            return;
        }

        const result = this.register(email, password, fullName);

        if (result.success) {
            alert(result.message);
            document.getElementById('register-form').reset();
            this.hideAllModals();
        } else {
            alert(result.message);
        }
    }

    handleProfileUpdate(e) {
        e.preventDefault();
        const fullName = document.getElementById('profile-fullname').value;
        const email = this.currentUser.email;

        const result = this.updateProfile(fullName, email);

        if (result.success) {
            alert(result.message);
            this.refreshAuthUI();
        } else {
            alert(result.message);
        }
    }

    handlePasswordChange(e) {
        e.preventDefault();
        const oldPassword = document.getElementById('password-old').value;
        const newPassword = document.getElementById('password-new').value;
        const confirmPassword = document.getElementById('password-confirm').value;

        const result = this.changePassword(oldPassword, newPassword, confirmPassword);

        if (result.success) {
            alert(result.message);
            document.getElementById('password-form').reset();
        } else {
            alert(result.message);
        }
    }

    saveFavoritesToProfile() {
        if (!this.currentUser) return;

        const users = this.getAllUsers();
        const userIndex = users.findIndex(u => u.id === this.currentUser.id);

        if (userIndex !== -1) {
            users[userIndex].favorites = favorites;
            this.saveUsers(users);
            this.currentUser.favorites = favorites;
            localStorage.setItem('webgis_currentUser', JSON.stringify(this.currentUser));
        }
    }

    loadUserFavorites() {
        if (this.currentUser && this.currentUser.favorites) {
            favorites = this.currentUser.favorites;
            updateFavoritesList();
        }
    }
}

let authSystem;
document.addEventListener('DOMContentLoaded', () => {
    authSystem = new AuthSystem();
    setupAutoSaveFavorites();
});

/* ===== FAVORITES/BOOKMARKS FEATURE (from features.js) ===== */
function loadFavorites() {
    const saved = localStorage.getItem('webgis_favorites');
    if (saved) {
        favorites = JSON.parse(saved);
        updateFavoritesList();
    }
}

function saveFavorites() {
    localStorage.setItem('webgis_favorites', JSON.stringify(favorites));
}

window.toggleFABMode = function() {

    if (!isAddingMode) {
        toggleAddPOI();
        return;
    }
    
    if (isAddingMode) {
        toggleAddPOI();
    }
};

function addCurrentMarkerToFavorites() {
    if (!searchMarker || !searchMarker._latlng) {
        alert('⚠️ Không có điểm tìm kiếm để thêm vào yêu thích');
        return;
    }
    
    const latlng = searchMarker.getLatLng();
    const input = prompt('📝 Nhập tên địa điểm yêu thích:', 'Địa điểm yêu thích');
    
    if (input === null) {
        return;
    }
    
    if (!input || input.trim() === '') {
        alert('⚠️ Vui lòng nhập tên địa điểm');
        return;
    }
    
    const favoriteItem = {
        id: Date.now(),
        lat: latlng.lat,
        lng: latlng.lng,
        name: input.trim(),
        timestamp: new Date().toLocaleString('vi-VN')
    };
    
    const exists = favorites.some(f => 
        Math.abs(f.lat - latlng.lat) < 0.00001 && 
        Math.abs(f.lng - latlng.lng) < 0.00001
    );
    
    if (exists) {
        alert('✅ Địa điểm này đã trong yêu thích!');
        return;
    }
    
    favorites.unshift(favoriteItem);
    saveFavorites();
    updateFavoritesList();
    
    const oldColor = searchMarker.options.fillColor;
    searchMarker.setStyle({ fillColor: '#ffc107', weight: 3.5 });
    setTimeout(() => {
        searchMarker.setStyle({ fillColor: oldColor, weight: 2.5 });
    }, 500);
    
    alert(`✅ Đã thêm "${input}" vào yêu thích!`);
}

window.toggleFavorite = function() {
    addCurrentMarkerToFavorites();
};

function updateFavoritesList() {
    const favoritesList = document.getElementById('favorites-list');
    if (!favoritesList) return;
    if (!favoritesList.dataset.eventsBound) {
        favoritesList.dataset.eventsBound = 'true';
        favoritesList.addEventListener('click', event => {
            const action = event.target.closest('[data-favorite-action]');
            if (!action) return;
            const id = Number(action.dataset.favoriteId);
            if (action.dataset.favoriteAction === 'remove') {
                event.stopPropagation();
                removeFavorite(id);
                return;
            }
            const favorite = favorites.find(item => item.id === id);
            if (favorite) goToFavorite(favorite.lat, favorite.lng, favorite.name, favorite.id);
        });
    }
    
    if (favorites.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'favorites-empty';
        empty.textContent = 'Chưa có địa điểm yêu thích';
        favoritesList.replaceChildren(empty);
        return;
    }
    const list = document.createDocumentFragment();
    favorites.forEach(fav => {
        const item = document.createElement('div');
        item.className = 'favorite-item';
        item.dataset.favoriteAction = 'go';
        item.dataset.favoriteId = String(fav.id);
        item.tabIndex = 0;
        item.setAttribute('role', 'button');
        const heading = document.createElement('div');
        heading.className = 'favorite-item-heading';
        const name = document.createElement('span');
        name.textContent = `⭐ ${fav.name}`;
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'favorite-remove-btn';
        remove.textContent = 'Xóa';
        remove.dataset.favoriteAction = 'remove';
        remove.dataset.favoriteId = String(fav.id);
        const coordinates = document.createElement('span');
        coordinates.className = 'favorite-coordinates';
        coordinates.textContent = `${fav.lat.toFixed(5)}, ${fav.lng.toFixed(5)}`;
        heading.append(name, remove);
        item.append(heading, coordinates);
        list.appendChild(item);
    });
    favoritesList.replaceChildren(list);
}

function goToFavorite(lat, lng, name, id) {
    map.flyTo([lat, lng], 16);
    
    if (searchMarker) {
        map.removeLayer(searchMarker);
    }
    
    searchMarker = L.circleMarker([lat, lng], {
        radius: 8,
        fillColor: '#ffc107',
        color: '#fff',
        weight: 2.5,
        opacity: 1,
        fillOpacity: 0.9
    }).addTo(map);
    
    const popupHTML = createCustomPopup(name, '⭐', 
        `<strong>Tọa độ:</strong> ${lat.toFixed(5)}, ${lng.toFixed(5)}<br><strong>Từ yêu thích</strong>`, true);
    
    searchMarker.bindPopup(popupHTML, { 
        maxWidth: 280,
        className: 'custom-marker-popup'
    });
    
    const tooltip = document.createElement('span');
    tooltip.textContent = `⭐ ${name}`;
    searchMarker.bindTooltip(tooltip, {
        permanent: true,
        direction: 'top',
        offset: [0, -15],
        className: 'marker-tooltip'
    });
    
    searchMarker.openPopup();
}

function removeFavorite(id) {
    favorites = favorites.filter(f => f.id !== id);
    saveFavorites();
    updateFavoritesList();
}

window.clearAllFavorites = function() {
    if (confirm('Bạn chắc chắn muốn xóa tất cả yêu thích?')) {
        favorites = [];
        saveFavorites();
        updateFavoritesList();
    }
};

/* ===== DISTANCE MEASUREMENT FEATURE ===== */
let measurementControl = null;
let measurementLayers = [];

window.startDistanceMeasure = function() {
    if (isMeasuring) {
        alert('Đang đo lường. Nhấp trên bản đồ để chọn điểm.');
        return;
    }
    
    isMeasuring = true;
    measurementPoints = [];
    measurementLayers = [];
    
    showMeasurementUI();
    
    map.on('click', addMeasurementPoint);
    map.on('contextmenu', function(e) { e.preventDefault(); });
    
    alert('🎯 Click trên bản đồ để đặt điểm. Khi xong, bấm "Hoàn Thành"');
};

function showMeasurementUI() {
    const fab = document.getElementById('fab-main-btn');
    const fabStatus = document.getElementById('fab-status');
    
    fab.style.bottom = 'calc(var(--statusbar-height, 0px) + 180px)';
    fab.style.background = '';
    fab.textContent = '✓';
    fab.title = 'Hoàn thành đo lường';
    fab.onclick = completeMeasurement;
    
    fabStatus.style.display = 'block';
    fabStatus.textContent = 'Đo lường: 0 điểm';
}

function addMeasurementPoint(e) {
    if (!isMeasuring) return;
    
    L.DomEvent.stopPropagation(e);
    
    const point = e.latlng;
    measurementPoints.push(point);
    
    const marker = L.circleMarker([point.lat, point.lng], {
        radius: 6,
        fillColor: '#667eea',
        color: '#fff',
        weight: 2,
        opacity: 1,
        fillOpacity: 0.9
    }).addTo(map).bindPopup(`Điểm ${measurementPoints.length}`, {
        closeButton: false,
        autoClose: true
    });
    
    measurementLayers.push(marker);
    
    document.getElementById('fab-status').textContent = `Đo lường: ${measurementPoints.length} điểm`;
    
    if (measurementPoints.length > 1) {
        const lastLine = L.polyline(
            [measurementPoints[measurementPoints.length - 2], measurementPoints[measurementPoints.length - 1]], 
            {
                color: '#667eea',
                weight: 2.5,
                opacity: 0.8,
                dashArray: '5, 5'
            }
        ).addTo(map);
        
        measurementLayers.push(lastLine);
    }
}

function completeMeasurement() {
    endDistanceMeasure();
}

function endDistanceMeasure(e) {
    if (e) {
        e.preventDefault();
    }
    
    isMeasuring = false;
    map.off('click', addMeasurementPoint);
    
    if (measurementPoints.length < 2) {
        alert('⚠️ Cần ít nhất 2 điểm để đo lường');
        resetFABButton();
        clearDistanceMeasure();
        return;
    }
    
    let totalDistance = 0;
    for (let i = 1; i < measurementPoints.length; i++) {
        totalDistance += map.distance(measurementPoints[i-1], measurementPoints[i]);
    }
    
    const fullKm = Math.floor(totalDistance / 1000);
    const remainingMeters = Math.round(totalDistance % 1000);
    const totalKm = (totalDistance / 1000).toFixed(3);
    
    const resultDiv = document.getElementById('measurement-result');
    const resultText = document.getElementById('measurement-result-text');
    if (resultDiv && resultText) {
        resultText.innerHTML = `✅ Hoàn tất đo lường!<br><strong>Khoảng cách:</strong> ${fullKm} km ${remainingMeters} m<br><strong>Tổng:</strong> ${totalKm} km`;
        resultDiv.style.display = 'block';
    } else {
        alert(`✅ Hoàn tất đo lường!\n\nKhoảng cách: ${fullKm} km ${remainingMeters} m\n(Tổng: ${totalKm} km)`);
    }
    
    resetFABButton();
}

window.clearDistanceMeasure = function() {
    measurementLayers.forEach(layer => {
        try {
            if (map.hasLayer(layer)) {
                map.removeLayer(layer);
            }
        } catch (e) {
            console.error('Error removing measurement layer:', e);
        }
    });
    
    map.eachLayer(function(layer) {
        if (layer instanceof L.Polyline && !(layer instanceof L.Polygon) && 
            layer.options.color === '#667eea' && layer.options.dashArray === '5, 5') {
            map.removeLayer(layer);
        }
        if (layer instanceof L.CircleMarker && 
            layer.options.fillColor === '#667eea' && layer.options.radius === 6) {
            map.removeLayer(layer);
        }
    });
    
    measurementPoints = [];
    measurementLayers = [];
    isMeasuring = false;
    map.off('click', addMeasurementPoint);
    
    const fabStatus = document.getElementById('fab-status');
    if (fabStatus) {
        fabStatus.style.display = 'none';
        fabStatus.textContent = '';
    }
    
    const resultDiv = document.getElementById('measurement-result');
    if (resultDiv) {
        resultDiv.style.display = 'none';
    }
    
    resetFABButton();
    alert('✅ Đã xóa tất cả điểm đo lường');
};

window.closeMeasurementResult = function() {
    const resultDiv = document.getElementById('measurement-result');
    if (resultDiv) {
        resultDiv.style.display = 'none';
    }
    resetFABButton();
};

/* ===== DRAWING TOOLS FEATURE ===== */
let currentDrawMode = null;
let drawnLayers = [];
let drawingPointMarkers = [];

window.toggleDrawing = function(type) {
    if (currentDrawMode === type) {
        finishDrawing();
        return;
    }
    
    if (currentDrawMode) {
        finishDrawing();
    }
    
    currentDrawMode = type;
    
    const fab = document.getElementById('fab-main-btn');
    const fabStatus = document.getElementById('fab-status');
    
    fab.style.bottom = 'calc(var(--statusbar-height, 0px) + 180px)';
    fab.style.background = '';
    fab.textContent = '✓';
    fab.title = 'Hoàn thành vẽ';
    fab.onclick = finishDrawing;
    
    fabStatus.style.display = 'block';
    fabStatus.textContent = `Vẽ ${type === 'polygon' ? 'Polygon' : 'Polyline'}...`;
    
    let points = [];
    let tempLine = null;
    
    const addDrawPoint = function(e) {
        L.DomEvent.stopPropagation(e);
        
        points.push(e.latlng);
        
        const marker = L.circleMarker([e.latlng.lat, e.latlng.lng], {
            radius: 5,
            fillColor: '#764ba2',
            color: '#fff',
            weight: 2,
            opacity: 1,
            fillOpacity: 0.9
        }).addTo(map);
        
        drawingPointMarkers.push(marker);
        
        if (points.length > 1) {
            if (tempLine) map.removeLayer(tempLine);
            
            tempLine = L.polyline(points, {
                color: '#764ba2',
                weight: 2.5,
                opacity: 0.8,
                dashArray: type === 'polygon' ? '' : '5,5'
            }).addTo(map);
            window.currentDrawLine = tempLine;
        }
        
        fabStatus.textContent = `Vẽ: ${points.length} điểm`;
    };
    
    const contextMenuHandler = function(e) {
        if (currentDrawMode === 'polygon' && points.length > 2) {
            if (e.originalEvent) L.DomEvent.preventDefault(e.originalEvent);
            finishDrawing();
        }
    };
    
    map.on('click', addDrawPoint);
    map.on('contextmenu', contextMenuHandler);
    
    window.currentDrawPoints = points;
    window.currentDrawLine = tempLine;
    window.addDrawPoint = addDrawPoint;
    window.contextMenuHandler = contextMenuHandler;
    
    alert(`🎨 Bắt đầu vẽ ${type === 'polygon' ? 'polygon' : 'polyline'}.\nNhấp trên bản đồ để thêm điểm.\nBấm "✓" hoặc chuột phải (polygon) để kết thúc.`);
};

function finishDrawing() {
    const points = window.currentDrawPoints || [];
    const tempLine = window.currentDrawLine;

    const minimumPoints = currentDrawMode === 'polygon' ? 3 : 2;
    if (points.length < minimumPoints) {
        alert(`Cần ít nhất ${minimumPoints} điểm để hoàn tất ${currentDrawMode === 'polygon' ? 'polygon' : 'đường'}.`);
        clearAllDrawings();
        return;
    }
    
    if (tempLine && map.hasLayer(tempLine)) {
        map.removeLayer(tempLine);
    }
    
    drawingPointMarkers.forEach(marker => {
        if (map.hasLayer(marker)) {
            map.removeLayer(marker);
        }
    });
    drawingPointMarkers = [];
    
    if (currentDrawMode === 'polygon' && points.length > 2) {
        const finalPolygon = L.polygon(points, {
            color: '#764ba2',
            fillColor: '#764ba2',
            fillOpacity: 0.25,
            weight: 2.5
        }).addTo(map);
        drawnLayers.push(finalPolygon);
        const setAoiButton = document.getElementById('workspace-set-aoi');
        if (setAoiButton) setAoiButton.disabled = false;
    } else if (currentDrawMode === 'polyline') {
        const finalLine = L.polyline(points, {
            color: '#764ba2',
            weight: 3,
            opacity: 0.9
        }).addTo(map);
        drawnLayers.push(finalLine);
    }
    
    map.off('click', window.addDrawPoint);
    map.off('contextmenu', window.contextMenuHandler);
    
    resetFABButton();
    currentDrawMode = null;
    window.currentDrawPoints = null;
    window.currentDrawLine = null;
    window.addDrawPoint = null;
    window.contextMenuHandler = null;
    
    alert(`✅ Hoàn tất vẽ! Nhấp "Xóa Tất Cả Vẽ" để xóa hình và đường.`);
}

window.clearAllDrawings = function() {
    if (activeStudyArea) window.clearStudyArea(false);
    drawnLayers.forEach(layer => {
        if (map.hasLayer(layer)) {
            map.removeLayer(layer);
        }
    });
    drawnLayers = [];
    const setAoiButton = document.getElementById('workspace-set-aoi');
    if (setAoiButton) setAoiButton.disabled = true;
    renderStudyAreaStats();
    
    drawingPointMarkers.forEach(marker => {
        if (map.hasLayer(marker)) {
            map.removeLayer(marker);
        }
    });
    drawingPointMarkers = [];
    
    const tempLine = window.currentDrawLine;
    if (tempLine && map.hasLayer(tempLine)) {
        map.removeLayer(tempLine);
        window.currentDrawLine = null;
    }
    
    map.eachLayer(layer => {
        if ((layer instanceof L.Polyline || layer instanceof L.Polygon) && 
            layer !== measurementPolyline) {
            if (layer.options && layer.options.fillColor !== '#667eea') {
                map.removeLayer(layer);
            }
        }
    });
    
    if (window.addDrawPoint) {
        map.off('click', window.addDrawPoint);
    }
    if (window.contextMenuHandler) {
        map.off('contextmenu', window.contextMenuHandler);
    }
    
    currentDrawMode = null;
    window.currentDrawPoints = null;
    window.currentDrawLine = null;
    window.addDrawPoint = null;
    window.contextMenuHandler = null;
    
    resetFABButton();
    alert('✅ Đã xóa tất cả vẽ (hình + đường + điểm)');
};

function resetFABButton() {
    const fab = document.getElementById('fab-main-btn');
    const fabStatus = document.getElementById('fab-status');
    
    fab.style.bottom = 'calc(var(--statusbar-height, 0px) + 20px)';
    fab.textContent = '+';
    fab.title = 'Thêm địa điểm';
    fab.onclick = toggleFABMode;
    
    fabStatus.style.display = 'none';
    fabStatus.textContent = '';
}

/* ===== EXPORT DATA FEATURE ===== */
window.exportMarkersAsGeoJSON = function() {
    if (poiMarkers.length === 0) {
        alert('Chưa có marker nào để xuất');
        return;
    }
    
    const features = poiMarkers.map((marker, idx) => {
        const latlng = marker.getLatLng();
        return {
            type: 'Feature',
            geometry: {
                type: 'Point',
                coordinates: [latlng.lng, latlng.lat]
            },
            properties: {
                id: idx,
                color: marker.options.fillColor,
                name: 'POI ' + idx
            }
        };
    });
    
    const geojson = {
        type: 'FeatureCollection',
        features: features
    };
    
    downloadJSON(geojson, 'webgis_markers.geojson');
};

window.exportMarkersAsCSV = function() {
    if (poiMarkers.length === 0) {
        alert('Chưa có marker nào để xuất');
        return;
    }
    
    let csv = 'ID,Latitude,Longitude,Color,Name\n';
    
    poiMarkers.forEach((marker, idx) => {
        const latlng = marker.getLatLng();
        csv += `${idx},${latlng.lat.toFixed(5)},${latlng.lng.toFixed(5)},${marker.options.fillColor},POI ${idx}\n`;
    });
    
    downloadCSV(csv, 'webgis_markers.csv');
};

function downloadJSON(data, filename) {
    const dataStr = JSON.stringify(data, null, 2);
    const dataBlob = new Blob([dataStr], { type: 'application/json' });
    downloadFile(dataBlob, filename);
}

function downloadCSV(data, filename) {
    const dataBlob = new Blob([data], { type: 'text/csv;charset=utf-8;' });
    downloadFile(dataBlob, filename);
}

function downloadFile(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    alert(`✅ Đã xuất ${filename}`);
}

const webGisProjectFormat = 'webgis-environment-project';
const webGisProjectVersion = 1;
const webGisProjectSizeLimit = 25 * 1024 * 1024;
const webGisProjectCategories = new Set([
    'basemap', 'imagery', 'ecosystem', 'hazard', 'weather', 'tide', 'datum', 'other',
    'landcover', 'water', 'ocean', 'air', 'population'
]);

function getWebGisProjectState() {
    const skippedLayers = [];
    const layers = environmentalOverlays.flatMap(config => {
        if (config.role === 'basemap') {
            return [{
                id: config.id,
                role: 'basemap',
                basemapKey: config.basemapKey,
                visible: config.visible
            }];
        }
        if (config.type === 'geojson' && config.sourceData) {
            return [{
                id: config.id,
                name: config.name,
                category: config.category,
                type: 'geojson',
                role: config.role || 'data',
                source: config.source,
                sourceUrl: config.sourceUrl,
                date: config.date,
                opacity: config.opacity,
                visible: config.visible,
                blendMode: config.blendMode,
                crs: config.crs,
                verticalDatum: config.verticalDatum,
                featureCount: config.featureCount,
                analysisMetadata: config.analysisMetadata || null,
                sourceData: config.sourceData
            }];
        }
        if (config.type === 'wms' || config.type === 'xyz') {
            const url = new URL(validateEnvironmentalUrl(config.url));
            if (url.username || url.password ||
                [...url.searchParams.keys()].some(key => /^(?:api[-_]?key|access[-_]?token|token|password|secret|signature)$/i.test(key))) {
                skippedLayers.push(`${config.name} (URL có thông tin xác thực)`);
                return [];
            }
            return [{
                id: config.id,
                name: config.name,
                category: config.category,
                type: config.type,
                role: config.role || 'data',
                source: config.source,
                sourceUrl: config.sourceUrl,
                url: config.url,
                layerName: config.layerName,
                timeParameter: config.timeParameter,
                date: config.date,
                minYear: config.minYear,
                temporalEnabled: config.temporalEnabled,
                catalogKey: config.catalogKey || undefined,
                opacity: config.opacity,
                visible: config.visible,
                blendMode: config.blendMode,
                crs: config.crs,
                verticalDatum: config.verticalDatum
            }];
        }
        skippedLayers.push(config.name || `Lớp ${config.id}`);
        return [];
    });
    const managedDrawingLayers = environmentalOverlays
        .filter(config => config.role === 'aoi')
        .map(config => config.sourceLayer);
    const unmanagedDrawings = drawnLayers.filter(layer => !managedDrawingLayers.includes(layer));
    if (poiMarkers.length) skippedLayers.push(`${poiMarkers.length} POI/marker chưa thuộc LayerManager`);
    if (unmanagedDrawings.length) skippedLayers.push(`${unmanagedDrawings.length} hình vẽ ngoài AOI chưa thuộc LayerManager`);
    if (routingControl) skippedLayers.push('lớp định tuyến hiện tại');

    const center = map.getCenter();
    const environmentDate = document.getElementById('environment-date')?.value || '';
    return {
        format: webGisProjectFormat,
        version: webGisProjectVersion,
        savedAt: new Date().toISOString(),
        view: { center: [center.lat, center.lng], zoom: map.getZoom() },
        settings: {
            currentBasemap: currentLayer,
            environmentRegion: document.getElementById('environment-region')?.value || 'south-central',
            environmentDate,
            environmentPhase: document.getElementById('environment-phase')?.value || '2020-present',
            environmentYear: Number(document.getElementById('environment-year')?.value),
            environmentalMinimumYear,
            synchronizedYear: Number(document.getElementById('workspace-time-slider')?.value),
            verticalDatum: document.getElementById('environment-datum')?.value || ''
        },
        layers,
        skippedLayers
    };
}

window.saveWebGisProject = function() {
    const status = document.getElementById('workspace-project-status');
    try {
        const project = getWebGisProjectState();
        const serialized = JSON.stringify(project, null, 2);
        if (new Blob([serialized]).size > webGisProjectSizeLimit) {
            throw new Error('Project vượt giới hạn 25 MB. Hãy giảm dung lượng GeoJSON cục bộ trước khi lưu.');
        }
        downloadJSON(project, 'webgis-project.json');
        const skippedNote = project.skippedLayers.length
            ? ` Không lưu được ${project.skippedLayers.length} lớp: ${project.skippedLayers.join(', ')}.`
            : '';
        const savedContent = [
            'phạm vi bản đồ',
            ...(project.layers.some(layer => layer.role === 'aoi') ? ['AOI'] : []),
            ...(project.layers.some(layer => layer.role !== 'basemap' && layer.role !== 'aoi')
                ? ['cấu hình lớp và dữ liệu GeoJSON']
                : [])
        ].join(', ');
        if (status) status.textContent = `Đã tạo webgis-project.json. Đã lưu: ${savedContent}.${skippedNote}`;
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        if (status) status.textContent = `Không thể lưu project: ${reason}`;
        setEnvironmentalStatus(`Không thể lưu project: ${reason}`, true);
    }
};

window.openWebGisProject = function() {
    const input = document.getElementById('webgis-project-file');
    if (!input) {
        setEnvironmentalStatus('Không tìm thấy ô chọn tệp project.', true);
        return;
    }
    input.click();
};

function validateWebGisProject(project) {
    if (!project || project.format !== webGisProjectFormat || project.version !== webGisProjectVersion) {
        throw new Error('Định dạng hoặc phiên bản project không được hỗ trợ.');
    }
    if (!Array.isArray(project.layers) || project.layers.length > 100) {
        throw new Error('Project phải chứa tối đa 100 lớp.');
    }
    const view = project.view;
    if (!view || !Array.isArray(view.center) || view.center.length !== 2 ||
        !Number.isFinite(view.center[0]) || !Number.isFinite(view.center[1]) ||
        Math.abs(view.center[0]) > 90 || Math.abs(view.center[1]) > 180 ||
        !Number.isFinite(view.zoom) || view.zoom < 0 || view.zoom > 24) {
        throw new Error('Phạm vi bản đồ trong project không hợp lệ.');
    }
    if (project.settings !== undefined && (!project.settings || typeof project.settings !== 'object' ||
        Array.isArray(project.settings))) {
        throw new Error('Thiết lập project không hợp lệ.');
    }

    const basemapKeys = new Set(Object.keys(mapLayers));
    const ids = new Set();
    let activeAoiCount = 0;
    let visibleBasemapCount = 0;
    project.layers.forEach(layer => {
        if (!layer || !Number.isInteger(layer.id) || ids.has(layer.id)) {
            throw new Error('Project chứa mã lớp không hợp lệ hoặc trùng lặp.');
        }
        ids.add(layer.id);
        if (layer.role === 'basemap') {
            if (!basemapKeys.has(layer.basemapKey) || typeof layer.visible !== 'boolean') {
                throw new Error('Project tham chiếu bản đồ nền không hợp lệ.');
            }
            if (layer.visible) visibleBasemapCount += 1;
            return;
        }
        if (typeof layer.name !== 'string' || !layer.name.trim() ||
            !webGisProjectCategories.has(layer.category) ||
            !Number.isFinite(layer.opacity) || layer.opacity < 0 || layer.opacity > 100 ||
            typeof layer.visible !== 'boolean' ||
            !Object.hasOwn(environmentalBlendModes, layer.blendMode) ||
            (layer.role !== undefined && !['data', 'aoi', 'analysis-result'].includes(layer.role))) {
            throw new Error('Metadata của một lớp trong project không hợp lệ.');
        }
        if (layer.role === 'aoi') activeAoiCount += 1;
        if (layer.type === 'geojson') {
            const data = layer.sourceData;
            const supportedTypes = new Set([
                'FeatureCollection', 'Feature', 'Point', 'MultiPoint', 'LineString',
                'MultiLineString', 'Polygon', 'MultiPolygon', 'GeometryCollection'
            ]);
            if (!data || !supportedTypes.has(data.type) ||
                (data.type === 'FeatureCollection' && !Array.isArray(data.features))) {
                throw new Error(`GeoJSON của lớp “${layer.name}” không hợp lệ.`);
            }
            if (data.type === 'FeatureCollection' && data.features.length > 25000) {
                throw new Error(`Lớp “${layer.name}” vượt giới hạn 25.000 đối tượng.`);
            }
            const bounds = L.geoJSON(data).getBounds();
            if (!bounds.isValid() &&
                !(layer.role === 'analysis-result' &&
                    data.type === 'FeatureCollection' && data.features.length === 0)) {
                throw new Error(`GeoJSON của lớp “${layer.name}” không có extent hợp lệ.`);
            }
            if (layer.role === 'aoi' &&
                !(data.type === 'Feature' &&
                    ['Polygon', 'MultiPolygon'].includes(data.geometry?.type))) {
                throw new Error('AOI trong project phải là một feature Polygon hoặc MultiPolygon.');
            }
            return;
        }
        if (layer.type !== 'wms' && layer.type !== 'xyz') {
            throw new Error(`Lớp “${layer.name}” có kiểu không được hỗ trợ trong project.`);
        }
        validateEnvironmentalUrl(layer.url);
        const parsedUrl = new URL(layer.url.replace(/\{(?:z|x|y|s|year|month|date)\}/g, 'tile'));
        if (parsedUrl.username || parsedUrl.password) {
            throw new Error(`URL lớp “${layer.name}” không được chứa thông tin đăng nhập.`);
        }
        if ([...parsedUrl.searchParams.keys()].some(key =>
            /^(?:api[-_]?key|access[-_]?token|token|password|secret|signature)$/i.test(key))) {
            throw new Error(`URL lớp “${layer.name}” chứa một tham số xác thực không được nhập từ project.`);
        }
        if (layer.type === 'wms' && (typeof layer.layerName !== 'string' || !layer.layerName.trim())) {
            throw new Error(`Lớp WMS “${layer.name}” thiếu tên lớp.`);
        }
        if (layer.timeParameter && !/^[A-Za-z][A-Za-z0-9_.:-]*$/.test(layer.timeParameter)) {
            throw new Error(`Lớp “${layer.name}” có tham số thời gian không hợp lệ.`);
        }
        if (typeof layer.date !== 'string' ||
            (layer.date && !isValidIsoCalendarDate(layer.date))) {
            throw new Error(`Ngày của lớp “${layer.name}” không hợp lệ.`);
        }
    });
    if (activeAoiCount > 1) throw new Error('Project chỉ được có một AOI đang hoạt động.');
    if (visibleBasemapCount > 1) throw new Error('Project không thể bật nhiều bản đồ nền cùng lúc.');
    const region = project.settings?.environmentRegion;
    if (region !== undefined && !['south-central', 'vietnam'].includes(region)) {
        throw new Error('Vùng quan sát trong project không được hỗ trợ.');
    }
    const basemap = project.settings?.currentBasemap;
    if (basemap !== undefined && !basemapKeys.has(basemap)) {
        throw new Error('Bản đồ nền mặc định trong project không được hỗ trợ.');
    }
    const phase = project.settings?.environmentPhase;
    if (phase !== undefined && !['2000-2009', '2010-2019', '2020-present'].includes(phase)) {
        throw new Error('Giai đoạn thời gian trong project không được hỗ trợ.');
    }
    const environmentDate = project.settings?.environmentDate;
    if (environmentDate !== undefined &&
        (typeof environmentDate !== 'string' || !isValidIsoCalendarDate(environmentDate))) {
        throw new Error('Ngày môi trường trong project không hợp lệ.');
    }
}

function restoreWebGisProject(project) {
    validateWebGisProject(project);
    const stagedLayers = project.layers.filter(saved => saved.role !== 'basemap').map(saved => {
        const config = {
            id: ++environmentalOverlayId,
            name: saved.name,
            category: saved.category,
            type: saved.type,
            role: ['aoi', 'analysis-result'].includes(saved.role) ? saved.role : undefined,
            analysisMetadata: saved.analysisMetadata || null,
            source: saved.source === 'aoi-point-screen'
                ? 'aoi-vector-screen'
                : saved.source || 'project-import',
            sourceUrl: saved.sourceUrl || saved.name,
            date: saved.date || '',
            opacity: saved.opacity,
            visible: saved.visible,
            errors: 0,
            blendMode: saved.blendMode,
            crs: saved.crs || 'Không khai báo',
            verticalDatum: saved.verticalDatum || 'Không khai báo',
            temporalEnabled: Boolean(saved.temporalEnabled),
            minYear: Number(saved.minYear) || 2000,
            layer: null
        };
        if (saved.type === 'geojson') {
            config.source = saved.source === 'aoi-point-screen'
                ? 'aoi-vector-screen'
                : saved.source || 'local-import';
            config.sourceData = saved.sourceData;
            config.featureCount = Number(saved.featureCount) || 1;
            configureEnvironmentalPane(config);
            config.layer = makeEnvironmentalGeoJsonLayer(config.sourceData, config.category, null, config.paneName);
            config.bounds = config.layer.getBounds();
            if (!config.bounds.isValid() &&
                !(config.role === 'analysis-result' &&
                    config.sourceData.type === 'FeatureCollection' && config.sourceData.features.length === 0)) {
                throw new Error(`Lớp “${config.name}” không có extent hợp lệ.`);
            }
            if (!config.bounds.isValid()) config.bounds = null;
            config.layer.setStyle({
                opacity: config.opacity / 100,
                fillOpacity: config.opacity / 100 * 0.55
            });
            if (config.role === 'aoi') {
                const sourceGroup = L.geoJSON(config.sourceData);
                config.sourceLayer = sourceGroup.getLayers().find(layer => layer instanceof L.Polygon);
                if (!config.sourceLayer) throw new Error('Không thể phục hồi polygon AOI.');
            }
        } else {
            config.url = saved.url;
            config.layerName = saved.layerName || '';
            config.timeParameter = saved.timeParameter || '';
            if (typeof attachCatalogMetadata === 'function') attachCatalogMetadata(config, saved.catalogKey);
            configureEnvironmentalPane(config);
            config.layer = makeEnvironmentalLayer(config);
            config.layer.on('tileerror', () => {
                config.errors += 1;
                renderEnvironmentalOverlays();
                setEnvironmentalStatus(`Không tải được ô bản đồ của “${config.name}” sau khi mở project. Kiểm tra URL, tên lớp, ngày, quyền truy cập và hỗ trợ CORS của máy chủ.`, true);
            });
        }
        return config;
    });

    const targetBasemap = project.layers.find(layer =>
        layer.role === 'basemap' && layer.visible)?.basemapKey || project.settings?.currentBasemap;
    window.clearEnvironmentalOverlays();
    if (targetBasemap && mapLayers[targetBasemap]) window.toggleLayer(targetBasemap);
    stagedLayers.forEach(config => {
        if (config.role === 'aoi') {
            drawnLayers.push(config.sourceLayer);
            activeStudyArea = config.sourceLayer;
            activeStudyAreaLayerId = config.id;
        }
        registerEnvironmentalLayer(config);
    });

    const settings = project.settings || {};
    const savedMinimumYear = Number(settings.environmentalMinimumYear);
    if (Number.isInteger(savedMinimumYear) && savedMinimumYear >= 2000 &&
        savedMinimumYear <= new Date().getFullYear()) {
        environmentalMinimumYear = savedMinimumYear;
    } else {
        environmentalMinimumYear = 2000;
    }
    if (settings.environmentRegion &&
        document.querySelector(`#environment-region option[value="${CSS.escape(settings.environmentRegion)}"]`)) {
        document.getElementById('environment-region').value = settings.environmentRegion;
    }
    if (settings.environmentPhase &&
        document.querySelector(`#environment-phase option[value="${CSS.escape(settings.environmentPhase)}"]`)) {
        document.getElementById('environment-phase').value = settings.environmentPhase;
        window.setEnvironmentalPhase();
    }
    if (settings.environmentDate && /^\d{4}-\d{2}-\d{2}$/.test(settings.environmentDate)) {
        document.getElementById('environment-date').value = settings.environmentDate;
        const yearInput = document.getElementById('environment-year');
        const savedYear = Number(settings.environmentDate.slice(0, 4));
        if (yearInput && savedYear >= Number(yearInput.min) && savedYear <= Number(yearInput.max)) {
            yearInput.value = String(savedYear);
            document.getElementById('environment-year-value').value = String(savedYear);
        }
    }
    if (settings.verticalDatum &&
        document.querySelector(`#environment-datum option[value="${CSS.escape(settings.verticalDatum)}"]`)) {
        document.getElementById('environment-datum').value = settings.verticalDatum;
    }
    const synchronizedYear = Number(settings.synchronizedYear);
    const timeline = document.getElementById('workspace-time-slider');
    if (timeline && Number.isInteger(synchronizedYear) &&
        synchronizedYear >= Number(timeline.min) && synchronizedYear <= Number(timeline.max)) {
        timeline.value = String(synchronizedYear);
        const temporalCount = environmentalOverlays.filter(config =>
            config.visible && config.temporalEnabled).length;
        document.getElementById('workspace-time-value').textContent =
            `${synchronizedYear} · ${temporalCount} lớp thời gian`;
    }

    map.setView(project.view.center, project.view.zoom);
    renderStudyAreaStats();
    renderAnalysisReadiness();
    updateEnvironmentalInsights();
    updateMapStatus();
}

window.loadWebGisProject = async function(event) {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    const status = document.getElementById('workspace-project-status');
    try {
        if (file.size > webGisProjectSizeLimit) {
            throw new Error('Project vượt giới hạn 25 MB.');
        }
        const project = JSON.parse(await file.text());
        restoreWebGisProject(project);
        const skippedNote = Array.isArray(project.skippedLayers) && project.skippedLayers.length
            ? ` Không có trong project: ${project.skippedLayers.join(', ')}.`
            : '';
        if (status) status.textContent = `Đã mở project “${file.name}”.${skippedNote}`;
        setEnvironmentalStatus(`Đã mở project “${file.name}”.`);
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        if (status) status.textContent = `Không thể mở project: ${reason}`;
        setEnvironmentalStatus(`Không thể mở project: ${reason}`, true);
    } finally {
        input.value = '';
    }
};

/* ===== FILE IMPORT FEATURE ===== */
window.importGeoFile = async function(event, fileType) {
    const input = event.target;
    const files = Array.from(input.files || []);
    if (!files.length) return;
    
    try {
        if (fileType === 'kmz' || fileType === 'kml') {
            await importKMZFile(files[0]);
        } else if (fileType === 'shp') {
            if (files.length === 1 && files[0].name.toLowerCase().endsWith('.zip')) {
                await importShapeFile(files[0]);
            } else {
                await importStandaloneShapeFiles(files);
            }
        } else if (fileType === 'geojson') {
            await importGeoJSONFile(files[0]);
        }
        
        event.target.value = '';
    } catch (error) {
        console.error('Import error:', error);
        alert(`❌ Lỗi import: ${error.message || error}`);
    } finally {
        input.value = '';
    }
};

async function importKMZFile(file) {
    if (file.size > 25 * 1024 * 1024) {
        throw new Error('KML/KMZ vượt giới hạn 25 MB để tránh làm chậm trình duyệt.');
    }
    const extension = file.name.split('.').pop()?.toLowerCase();
    if (extension === 'kmz') {
        if (typeof JSZip === 'undefined') throw new Error('Không tải được JSZip để đọc KMZ.');
        const archive = await JSZip.loadAsync(file);
        validateZipArchiveSize(archive);
        const kmlFiles = Object.values(archive.files).filter(entry =>
            !entry.dir && entry.name.toLowerCase().endsWith('.kml'));
        const kmlEntry = kmlFiles.find(entry => /(^|\/)doc\.kml$/i.test(entry.name)) || kmlFiles[0];
        if (!kmlEntry) throw new Error('KMZ không chứa tệp KML.');
        parseKMLContent(await kmlEntry.async('string'), file.name);
    } else if (extension === 'kml') {
        const text = await file.text();
        parseKMLContent(text, file.name);
    } else {
        throw new Error('File không phải là KMZ hoặc KML');
    }
}

function parseKMLContent(kmlText, fileName = 'Imported KML') {
    const parser = new DOMParser();
    const kmlDoc = parser.parseFromString(kmlText, 'application/xml');
    if (kmlDoc.getElementsByTagName('parsererror').length > 0) {
        throw new Error('Lỗi parse KML.');
    }

    const features = [];
    const placemarks = Array.from(kmlDoc.getElementsByTagNameNS('*', 'Placemark'));
    const toCoordinates = coordinateText => (coordinateText || '')
        .trim()
        .split(/\s+/)
        .map(token => token.split(',').map(Number))
        .filter(values => values.length >= 2 && Number.isFinite(values[0]) && Number.isFinite(values[1]) &&
            values[0] >= -180 && values[0] <= 180 && values[1] >= -90 && values[1] <= 90)
        .map(([longitude, latitude]) => [longitude, latitude]);

    placemarks.forEach((placemark, index) => {
        const name = placemark.getElementsByTagNameNS('*', 'name')[0]?.textContent?.trim() || `Đối tượng ${index + 1}`;
        const description = placemark.getElementsByTagNameNS('*', 'description')[0]?.textContent?.trim() || '';
        const properties = { name, description };
        const pushGeometry = geometry => features.push({ type: 'Feature', properties, geometry });

        Array.from(placemark.getElementsByTagNameNS('*', 'Point')).forEach(point => {
            const coordinates = toCoordinates(point.getElementsByTagNameNS('*', 'coordinates')[0]?.textContent);
            if (coordinates.length) pushGeometry({ type: 'Point', coordinates: coordinates[0] });
        });
        Array.from(placemark.getElementsByTagNameNS('*', 'LineString')).forEach(line => {
            const coordinates = toCoordinates(line.getElementsByTagNameNS('*', 'coordinates')[0]?.textContent);
            if (coordinates.length >= 2) pushGeometry({ type: 'LineString', coordinates });
        });
        Array.from(placemark.getElementsByTagNameNS('*', 'Polygon')).forEach(polygon => {
            const outerRing = polygon.getElementsByTagNameNS('*', 'outerBoundaryIs')[0];
            const coordinates = toCoordinates(outerRing?.getElementsByTagNameNS('*', 'coordinates')[0]?.textContent);
            if (coordinates.length < 3) return;
            const first = coordinates[0];
            const last = coordinates[coordinates.length - 1];
            if (first[0] !== last[0] || first[1] !== last[1]) coordinates.push([...first]);
            pushGeometry({ type: 'Polygon', coordinates: [coordinates] });
        });
    });

    if (features.length === 0) throw new Error('Không tìm thấy hình học KML hợp lệ.');
    const config = registerLocalGeoJSON({ type: 'FeatureCollection', features }, fileName, 'other');
    alert(`✅ Đã import ${config.featureCount} đối tượng từ KML!`);
}

async function importGeoJSONFile(file) {
    if (file.size > 25 * 1024 * 1024) {
        throw new Error('GeoJSON vượt giới hạn 25 MB để tránh làm chậm trình duyệt.');
    }
    const text = await file.text();
    const geojson = JSON.parse(text);
    const config = registerLocalGeoJSON(geojson, file.name, 'other');
    alert(`✅ Đã import ${config.featureCount} đối tượng từ GeoJSON!`);
}

function registerLocalGeoJSON(data, name, category, verticalDatum = 'Không áp dụng', sourceCrs = '') {
    if (data && data.type === 'FeatureCollection' && Array.isArray(data.features) &&
        data.features.length > 25000) {
        throw new Error('GeoJSON vượt giới hạn 25.000 đối tượng để bảo đảm bản đồ phản hồi tốt.');
    }
    const supportedTypes = new Set([
        'FeatureCollection', 'Feature', 'Point', 'MultiPoint', 'LineString',
        'MultiLineString', 'Polygon', 'MultiPolygon', 'GeometryCollection'
    ]);
    if (!data || !supportedTypes.has(data.type)) {
        throw new Error('Tệp phải là GeoJSON FeatureCollection, Feature hoặc Geometry hợp lệ.');
    }

    const featureCount = data.type === 'FeatureCollection' ? data.features.length : 1;
    const declaredCrs = data.crs?.properties?.name;
    const config = {
        id: ++environmentalOverlayId,
        name,
        category,
        type: 'geojson',
        source: 'local-import',
        sourceUrl: name,
        date: '',
        opacity: 80,
        visible: true,
        errors: 0,
        layer: null,
        verticalDatum,
        crs: sourceCrs || (typeof declaredCrs === 'string'
            ? declaredCrs
            : 'EPSG:4326 (GeoJSON RFC 7946; verify source)'),
        blendMode: 'normal',
        featureCount,
        sourceData: data
    };
    configureEnvironmentalPane(config);
    config.layer = makeEnvironmentalGeoJsonLayer(data, category, null, config.paneName);
    config.bounds = config.layer.getBounds();
    if (!config.bounds.isValid()) {
        throw new Error('GeoJSON không có hình học hợp lệ để hiển thị.');
    }

    registerEnvironmentalLayer(config);
    map.fitBounds(config.bounds, { maxZoom: 14, padding: [24, 24] });
    return config;
}

async function importShapeFile(file) {
    if (file.size > 25 * 1024 * 1024) {
        throw new Error('ZIP Shapefile vượt giới hạn 25 MB.');
    }
    if (!file.name.toLowerCase().endsWith('.zip')) {
        throw new Error('Hãy chọn ZIP chứa các thành phần .shp, .dbf và .prj WGS 84; không thể mở riêng một tệp .shp.');
    }
    if (typeof shapefile === 'undefined') {
        throw new Error('Không tải được thư viện đọc Shapefile. Kiểm tra kết nối rồi tải lại trang.');
    }
    if (typeof JSZip === 'undefined') {
        throw new Error('Không tải được JSZip để đọc gói Shapefile.');
    }
    const archive = await JSZip.loadAsync(file);
    validateZipArchiveSize(archive);
    const entries = Object.values(archive.files).filter(entry => !entry.dir);
    const shapeEntries = entries.filter(entry => entry.name.toLowerCase().endsWith('.shp'));
    if (shapeEntries.length !== 1) {
        throw new Error('ZIP phải chứa đúng một bộ Shapefile (.shp, .dbf và .prj cùng thư mục, cùng tên).');
    }
    const shapeEntry = shapeEntries[0];
    const slashIndex = shapeEntry.name.lastIndexOf('/');
    const directory = slashIndex >= 0 ? shapeEntry.name.slice(0, slashIndex + 1) : '';
    const stem = shapeEntry.name.slice(slashIndex + 1).replace(/\.shp$/i, '');
    const findSibling = extension => entries.find(entry =>
        entry.name.toLowerCase() === `${directory}${stem}.${extension}`.toLowerCase());
    const dbfEntry = findSibling('dbf');
    const projectionEntry = findSibling('prj');
    if (!dbfEntry || !projectionEntry) {
        throw new Error('Thiếu .dbf hoặc .prj cùng tên với .shp. Cần khai báo CRS địa lý WGS 84 / EPSG:4326.');
    }
    const projectionText = await projectionEntry.async('string');
    validateWgs84ShapefileProjection(projectionText);
    const encodingEntry = findSibling('cpg');
    const encoding = encodingEntry ? parseShapefileEncoding(await encodingEntry.async('string')) : 'windows-1252';

    const [shapeData, dbfData] = await Promise.all([
        shapeEntry.async('uint8array'),
        dbfEntry.async('uint8array')
    ]);
    await registerShapefileData(shapeData, dbfData, stem, `${stem}.zip · Shapefile`, encoding);
}

async function importStandaloneShapeFiles(files) {
    if (files.length > 5) {
        throw new Error('Chọn tối đa 5 thành phần của cùng một Shapefile (.shp, .dbf, .prj và tùy chọn .shx/.cpg).');
    }
    const totalSize = files.reduce((total, file) => total + file.size, 0);
    if (totalSize > 25 * 1024 * 1024) {
        throw new Error('Tổng dung lượng các thành phần Shapefile vượt giới hạn 25 MB.');
    }
    const entries = new Map();
    for (const file of files) {
        const extension = file.name.split('.').pop()?.toLowerCase() || '';
        if (!['shp', 'dbf', 'prj', 'shx', 'cpg'].includes(extension)) {
            throw new Error(`Không hỗ trợ thành phần Shapefile “${file.name}”. Chọn cùng một bộ .shp, .dbf, .prj và tùy chọn .shx/.cpg.`);
        }
        if (entries.has(extension)) {
            throw new Error(`Chọn đúng một tệp .${extension} cho mỗi bộ Shapefile.`);
        }
        entries.set(extension, file);
    }
    const shapeFile = entries.get('shp');
    const dbfFile = entries.get('dbf');
    const projectionFile = entries.get('prj');
    if (!shapeFile || !dbfFile || !projectionFile) {
        throw new Error('Thiếu thành phần bắt buộc. Chọn cùng lúc .shp, .dbf và .prj WGS 84.');
    }
    const stemFor = file => file.name.slice(0, file.name.lastIndexOf('.')).toLowerCase();
    const stem = stemFor(shapeFile);
    if ([dbfFile, projectionFile, entries.get('shx'), entries.get('cpg')]
        .filter(Boolean)
        .some(file => stemFor(file) !== stem)) {
        throw new Error('Các thành phần .shp/.dbf/.prj/.shx/.cpg phải cùng tên cơ sở.');
    }
    if (typeof shapefile === 'undefined') {
        throw new Error('Không tải được thư viện đọc Shapefile. Kiểm tra kết nối rồi tải lại trang.');
    }
    const projectionText = await projectionFile.text();
    validateWgs84ShapefileProjection(projectionText);
    const encodingFile = entries.get('cpg');
    const encoding = encodingFile ? parseShapefileEncoding(await encodingFile.text()) : 'windows-1252';
    const [shapeBuffer, dbfBuffer] = await Promise.all([
        shapeFile.arrayBuffer(),
        dbfFile.arrayBuffer()
    ]);
    await registerShapefileData(
        new Uint8Array(shapeBuffer),
        new Uint8Array(dbfBuffer),
        shapeFile.name.slice(0, shapeFile.name.lastIndexOf('.')),
        `${shapeFile.name} · bộ Shapefile`,
        encoding
    );
}

function parseShapefileEncoding(cpgText) {
    const label = cpgText.trim().replace(/^["']|["']$/g, '');
    if (!label || label.length > 40) {
        throw new Error('Tệp .cpg không khai báo nhãn encoding hợp lệ.');
    }
    const numericCodePages = {
        '65001': 'utf-8',
        '1252': 'windows-1252',
        '1258': 'windows-1258',
        '932': 'shift_jis',
        '936': 'gbk',
        '949': 'euc-kr',
        '950': 'big5'
    };
    const encoding = numericCodePages[label] || label;
    try {
        new TextDecoder(encoding);
    } catch {
        throw new Error(`Không hỗ trợ encoding “${label}” trong .cpg; hãy chuyển DBF sang UTF-8 hoặc Windows-1252.`);
    }
    return encoding;
}

function validateWgs84ShapefileProjection(projectionText) {
    const geographicWgs84 = /^\s*(?:GEOGCS|GEOGCRS|GEODCRS)\s*\[/i.test(projectionText) &&
        /WGS(?:[_\s]?1984|[_\s]?84)|EPSG[^0-9]*4326/i.test(projectionText);
    if (!geographicWgs84) {
        throw new Error('CRS của Shapefile phải là hệ địa lý WGS 84 / EPSG:4326. Hãy chuyển đổi dữ liệu trước khi nhập.');
    }
}

async function registerShapefileData(shapeData, dbfData, stem, sourceName, encoding) {
    if (typeof shapefile === 'undefined') {
        throw new Error('Không tải được thư viện đọc Shapefile. Kiểm tra kết nối rồi tải lại trang.');
    }
    const source = await shapefile.open(shapeData, dbfData, { encoding });
    const features = [];
    while (true) {
        const record = await source.read();
        if (record.done) break;
        if (!record.value) continue;
        if (record.value.geometry) {
            const visitCoordinates = coordinates => {
                if (!Array.isArray(coordinates)) return;
                if (typeof coordinates[0] === 'number' && typeof coordinates[1] === 'number') {
                    const [longitude, latitude] = coordinates;
                    if (!Number.isFinite(longitude) || !Number.isFinite(latitude) ||
                        Math.abs(longitude) > 180 || Math.abs(latitude) > 90) {
                        throw new Error('Tọa độ Shapefile nằm ngoài phạm vi WGS 84 lon/lat.');
                    }
                    return;
                }
                coordinates.forEach(visitCoordinates);
            };
            visitCoordinates(record.value.geometry.coordinates);
        }
        features.push(record.value);
        if (features.length > 25000) {
            throw new Error('Shapefile vượt giới hạn 25.000 đối tượng để bảo đảm bản đồ phản hồi tốt.');
        }
    }
    const config = registerLocalGeoJSON(
        { type: 'FeatureCollection', features },
        sourceName,
        'other',
        'Không áp dụng',
        'EPSG:4326 (xác nhận từ .prj)'
    );
    setEnvironmentalStatus(`Đã import ${config.featureCount} đối tượng từ Shapefile WGS 84 “${stem}”.`);
}

function validateZipArchiveSize(archive) {
    const entries = Object.values(archive.files).filter(entry => !entry.dir);
    if (entries.length > 2000) throw new Error('Gói ZIP vượt giới hạn 2.000 tệp.');
    const expandedSize = entries.reduce((total, entry) => {
        const size = Number(entry._data?.uncompressedSize);
        if (!Number.isSafeInteger(size) || size < 0) {
            throw new Error('Không xác minh được kích thước giải nén an toàn của gói ZIP.');
        }
        return total + size;
    }, 0);
    if (expandedSize > 100 * 1024 * 1024) {
        throw new Error('Nội dung giải nén của gói ZIP vượt giới hạn 100 MB.');
    }
}

window.addEventListener('DOMContentLoaded', () => {
    loadFavorites();
    resetFABButton();
    const ndviAoiCheckbox = document.getElementById('environment-ndvi-use-aoi');
    ndviAoiCheckbox?.addEventListener('change', updateNdviAoiControl);
    document.getElementById('workspace-polygon-aoi-source')
        ?.addEventListener('change', updateAoiPolygonFeatureOptions);
    document.getElementById('workspace-polygon-aoi-feature')
        ?.addEventListener('change', updateAoiPolygonFeatureOptions);
    updateNdviAoiControl();
    window.updateLocalRasterIndexInputs?.();
    updateAoiPolygonSourceOptions();
});

// ===== ENVIRONMENTAL TIME-SERIES OVERLAYS =====
const environmentalOverlays = [];
let environmentalOverlayId = 0;
let environmentalMinimumYear = 2000;
const environmentalPerformanceBudget = { visibleLayers: 12, remoteTileLayers: 8 };
const environmentalBlendModes = {
    normal: 'normal',
    multiply: 'multiply',
    screen: 'screen',
    difference: 'difference',
    overlay: 'overlay'
};

const environmentalRegions = {
    'south-central': [[10.5, 107.1], [16.5, 111.5]],
    vietnam: [[8.2, 102.1], [23.4, 109.7]]
};

const environmentalColors = {
    basemap: '#667085',
    imagery: '#2584c7',
    ecosystem: '#a855f7',
    weather: '#2c9c69',
    tide: '#168b9a',
    datum: '#8c63b5',
    hazard: '#d97706',
    other: '#667085'
};

const environmentalCategoryNames = {
    basemap: 'Bản đồ nền',
    imagery: 'Ảnh viễn thám',
    ecosystem: 'Hệ sinh thái / đa dạng sinh học',
    hazard: 'Nguy cơ / dị thường',
    weather: 'Thời tiết / khí hậu',
    tide: 'Trạm triều / mực nước',
    datum: 'Cao độ / datum',
    other: 'Khác'
};

window.addEventListener('DOMContentLoaded', () => {
    const layerWorkspace = document.getElementById('layer-workspace');
    const environmentalSection = document.querySelector('.environmental-section');
    if (layerWorkspace && environmentalSection) layerWorkspace.appendChild(environmentalSection);
    const basemapSources = {
        street: ['Đường phố', 'CARTO Voyager → Esri Street → OpenStreetMap (tự chuyển khi lỗi)'],
        satellite: ['Vệ tinh', 'Esri World Imagery'],
        terrain: ['Địa hình', 'OpenTopoMap → Esri World Topographic'],
        light: ['Nền xám', 'CARTO Positron → Esri Light Gray']
    };
    Object.entries(mapLayers).forEach(([key, layer]) => {
        const [name, source] = basemapSources[key];
        registerEnvironmentalLayer({
            id: ++environmentalOverlayId,
            name: `Nền · ${name}`,
            category: 'basemap',
            type: 'basemap',
            source: 'basemap',
            sourceUrl: source,
            date: '',
            opacity: 100,
            visible: key === currentLayer,
            errors: 0,
            layer,
            paneName: 'basemapPane',
            blendMode: 'normal',
            crs: 'EPSG:3857 (tile map projection)',
            verticalDatum: 'Không áp dụng',
            role: 'basemap',
            basemapKey: key
        });
    });
    updateBasemapSelection(currentLayer);

    const dateInput = document.getElementById('environment-date');
    const yearInput = document.getElementById('environment-year');
    if (dateInput) {
        const now = new Date();
        dateInput.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    }
    if (yearInput) {
        const currentYear = new Date().getFullYear();
        yearInput.max = String(currentYear);
        yearInput.value = String(currentYear);
        const currentPhase = document.querySelector('#environment-phase option[value="2020-present"]');
        if (currentPhase) currentPhase.textContent = `2020–${currentYear}`;
    }
    if (dateInput && yearInput) {
        dateInput.addEventListener('change', () => {
            const year = Number(dateInput.value.slice(0, 4));
            const min = Number(yearInput.min);
            const max = Number(yearInput.max);
            if (Number.isFinite(year) && year >= min && year <= max) {
                yearInput.value = String(year);
                document.getElementById('environment-year-value').value = String(year);
            }
            updateMapStatus();
        });
    }
    document.getElementById('environment-region')?.addEventListener('change', updateEnvironmentalInsights);
    document.getElementById('environment-layer-filter')?.addEventListener('change', renderEnvironmentalOverlays);
    document.getElementById('environment-layer-search')?.addEventListener('input', renderEnvironmentalOverlays);
    document.getElementById('environment-compare-position')?.addEventListener('input', updateEnvironmentalComparePosition);
    document.getElementById('workspace-point-source')?.addEventListener('change', updateAoiPointSourceOptions);
    document.getElementById('workspace-time-slider')?.addEventListener('input', event => {
        applySynchronizedEnvironmentalYear(Number(event.target.value));
    });
    document.getElementById('environment-datum')?.addEventListener('change', updateMapStatus);
    updateEnvironmentForm();
    setEnvironmentalPhase();
    renderEnvironmentalOverlays();
    const timeline = document.getElementById('workspace-time-slider');
    if (timeline) {
        timeline.max = String(new Date().getFullYear());
        timeline.value = timeline.max;
        document.getElementById('workspace-time-value').textContent = timeline.value;
    }
});

function updateEnvironmentForm() {
    const typeInput = document.getElementById('environment-type');
    const wmsFields = document.getElementById('environment-wms-fields');
    if (typeInput && wmsFields) {
        wmsFields.hidden = typeInput.value !== 'wms';
    }
}

window.updateEnvironmentForm = updateEnvironmentForm;

window.zoomToEnvironmentRegion = function() {
    const regionInput = document.getElementById('environment-region');
    const bounds = environmentalRegions[regionInput.value] || environmentalRegions['south-central'];
    map.fitBounds(bounds, { padding: [24, 24] });
};

window.useNasaGibsPreset = function(product = 'modis') {
    const products = {
        modis: {
            name: 'NASA MODIS Terra · True Color',
            layer: 'MODIS_Terra_CorrectedReflectance_TrueColor',
            category: 'imagery',
            minYear: 2000
        },
        viirs: {
            name: 'NASA VIIRS Suomi NPP · True Color',
            layer: 'VIIRS_SNPP_CorrectedReflectance_TrueColor',
            category: 'imagery',
            minYear: 2015
        }
    };
    const selected = products[product] || products.modis;
    const values = {
        'environment-name': selected.name,
        'environment-category': selected.category,
        'environment-type': 'wms',
        'environment-url': 'https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi',
        'environment-layer-name': selected.layer,
        'environment-time-param': 'TIME'
    };
    Object.entries(values).forEach(([id, value]) => {
        document.getElementById(id).value = value;
    });
    const yearInput = document.getElementById('environment-year');
    environmentalMinimumYear = selected.minYear;
    yearInput.min = String(selected.minYear);
    updateEnvironmentForm();
    setEnvironmentalPhase();
    syncEnvironmentalYear();
    setEnvironmentalStatus(`Đã điền mẫu ${selected.name} từ NASA GIBS. Chọn ngày có dữ liệu rồi thêm lớp; ảnh có thể bị mây che hoặc chưa được cập nhật tới ngày gần nhất.`);
};

const environmentalPresets = {
    modis: {
        name: 'NASA MODIS Terra · Ảnh màu thực',
        layer: 'MODIS_Terra_CorrectedReflectance_TrueColor',
        category: 'imagery',
        minYear: 2000,
        blendMode: 'normal',
        temporal: true
    },
    viirs: {
        name: 'NASA VIIRS Suomi NPP · Ảnh màu thực',
        layer: 'VIIRS_SNPP_CorrectedReflectance_TrueColor',
        category: 'imagery',
        minYear: 2015,
        blendMode: 'normal',
        temporal: true
    },
    fires: {
        name: 'NASA MODIS Terra · Dị thường nhiệt',
        layer: 'MODIS_Terra_Thermal_Anomalies_All',
        category: 'hazard',
        minYear: 2000,
        blendMode: 'screen',
        temporal: false
    },
    'fires-viirs': {
        name: 'NASA VIIRS · Dị thường nhiệt 375 m',
        layer: 'VIIRS_SNPP_Thermal_Anomalies_375m_All',
        category: 'hazard',
        minYear: 2015,
        blendMode: 'screen',
        temporal: false
    },
    flood: {
        name: 'NASA MODIS · Bản đồ ngập 1 ngày',
        layer: 'MODIS_Combined_Flood_1-Day',
        category: 'hazard',
        minYear: 2021,
        blendMode: 'screen',
        temporal: true
    },
    temperature: {
        name: 'NASA MODIS Terra · Nhiệt độ bề mặt ban ngày',
        layer: 'MODIS_Terra_Land_Surface_Temp_Day',
        category: 'weather',
        minYear: 2000,
        blendMode: 'multiply',
        temporal: true
    },
    ndvi: {
        name: 'NASA MODIS Terra · NDVI 8 ngày',
        layer: 'MODIS_Terra_NDVI_8Day',
        category: 'ecosystem',
        minYear: 2025,
        blendMode: 'multiply',
        temporal: true
    },
    chlorophyll: {
        name: 'NASA Aqua MODIS · Nồng độ diệp lục-a',
        layer: 'MODIS_Aqua_L2_Chlorophyll_A',
        category: 'ecosystem',
        minYear: 2002,
        blendMode: 'multiply',
        temporal: true
    }
};

window.addEnvironmentalPreset = function(product) {
    const preset = environmentalPresets[product];
    if (!preset) {
        setEnvironmentalStatus('Không nhận diện được bộ dữ liệu NASA đã chọn.', true);
        return;
    }
    try {
        const date = getEnvironmentalDate();
        if (Number(date.slice(0, 4)) < preset.minYear) {
            throw new Error(`Lớp này chỉ có dữ liệu từ ${preset.minYear}. Hãy chọn lại năm trước khi nạp.`);
        }
        const config = {
            id: ++environmentalOverlayId,
            name: preset.name,
            category: preset.category,
            type: 'wms',
            url: 'https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi',
            layerName: preset.layer,
            timeParameter: preset.temporal ? 'TIME' : '',
            date: preset.temporal ? date : '',
            opacity: 75,
            visible: true,
            errors: 0,
            temporalEnabled: preset.temporal,
            minYear: preset.minYear,
            blendMode: preset.blendMode,
            source: 'NASA GIBS',
            sourceUrl: 'https://nasa-gibs.github.io/gibs-api-docs/',
            verticalDatum: 'Không áp dụng',
            layer: null
        };
        configureEnvironmentalPane(config);
        config.layer = makeEnvironmentalLayer(config);
        config.layer.on('tileerror', () => {
            config.errors += 1;
            renderEnvironmentalOverlays();
            setEnvironmentalStatus(`NASA GIBS không trả ô ảnh cho “${config.name}”${config.date ? ` ở ${config.date}` : ''}. Kiểm tra khả dụng của sản phẩm.`, true);
        });
        registerEnvironmentalLayer(config);
        setEnvironmentalStatus(`Đã nạp ${config.name}${config.date ? ` · ${date}` : ' · ảnh mới nhất khả dụng'}. Có thể chồng lớp và thay đổi chế độ phối trộn.`);
    } catch (error) {
        setEnvironmentalStatus(error instanceof Error ? error.message : String(error), true);
    }
};

function getEnvironmentalPhaseRange() {
    const phase = document.getElementById('environment-phase').value;
    const currentYear = new Date().getFullYear();
    if (phase === '2020-present') return [2020, currentYear];
    const [start, end] = phase.split('-').map(Number);
    return [start, Math.min(end, currentYear)];
}

function getEnvironmentalYearRange() {
    const [phaseStart, phaseEnd] = getEnvironmentalPhaseRange();
    const availableStart = Math.max(phaseStart, environmentalMinimumYear);
    return [availableStart, Math.max(availableStart, phaseEnd)];
}

window.setEnvironmentalPhase = function() {
    const yearInput = document.getElementById('environment-year');
    const [start, end] = getEnvironmentalYearRange();
    yearInput.min = String(start);
    yearInput.max = String(end);
    yearInput.value = String(end);
    syncEnvironmentalYear();
    if (start > end || (start > 2000 && document.getElementById('environment-phase').value !== '2020-present')) {
        setEnvironmentalStatus(`Giai đoạn đang chọn bắt đầu trước thời điểm dữ liệu khả dụng của lớp mẫu. Năm sớm nhất có thể chọn là ${start}; hãy xác nhận phạm vi ngày trong metadata của dịch vụ.`);
    }
};

window.syncEnvironmentalYear = function() {
    const yearInput = document.getElementById('environment-year');
    const dateInput = document.getElementById('environment-date');
    if (!yearInput || !dateInput) return;
    const year = Number(yearInput.value);
    const value = dateInput.value || `${year}-01-01`;
    const [, month = '01', day = '01'] = value.split('-');
    const lastDay = new Date(Date.UTC(year, Number(month), 0)).getUTCDate();
    const safeDay = String(Math.min(Number(day), lastDay)).padStart(2, '0');
    dateInput.value = `${year}-${month}-${safeDay}`;
    const yearOutput = document.getElementById('environment-year-value');
    if (yearOutput) yearOutput.value = String(year);
    updateMapStatus();
};

function getEnvironmentalRegion() {
    const regionKey = document.getElementById('environment-region').value;
    const bounds = environmentalRegions[regionKey] || environmentalRegions['south-central'];
    const [[south, west], [north, east]] = bounds;
    return { regionKey, bounds, south, west, north, east };
}

function isValidIsoCalendarDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function getEnvironmentalDate() {
    const value = document.getElementById('environment-date').value;
    if (!isValidIsoCalendarDate(value)) {
        throw new Error('Ngày không hợp lệ.');
    }
    return value;
}

function validateEnvironmentalUrl(value) {
    const candidate = value.trim().replace(/\{(?:z|x|y|s|year|month|date)\}/g, 'tile');
    let parsedUrl;
    try {
        parsedUrl = new URL(candidate);
    } catch (error) {
        throw new Error('URL dịch vụ không hợp lệ.');
    }
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
        throw new Error('URL dịch vụ phải dùng HTTP hoặc HTTPS.');
    }
    return value.trim();
}

function getEnvironmentalTimeValue(parameter, date) {
    switch (parameter.toLowerCase()) {
        case 'year':
            return date.slice(0, 4);
        case 'month':
            return date.slice(0, 7);
        case 'date':
        case 'day':
        case 'time':
        default:
            return date;
    }
}

function supportsEnvironmentalTime(config) {
    if (config.type === 'wms') return Boolean(config.timeParameter);
    return config.type === 'xyz' && /\{(?:year|month|date)\}/.test(config.url);
}

function updateEnvironmentalLayerDate(config, date) {
    if (typeof resolveCoverageDate === 'function') date = resolveCoverageDate(config, date);
    config.date = date;
    if (config.type === 'wms' && config.yearSeries) {
        config.layer.setParams({ layers: config.layerName });
    } else if (config.type === 'wms' && config.timeParameter) {
        config.layer.setParams({
            [config.timeParameter]: getEnvironmentalTimeValue(config.timeParameter, date)
        });
    } else if (config.type === 'xyz') {
        config.layer.setUrl(getEnvironmentalTileUrl(config));
    }
}

function configureEnvironmentalPane(config) {
    if (!config.paneName) config.paneName = `environmental-pane-${config.id}`;
    const pane = map.getPane(config.paneName) || map.createPane(config.paneName);
    pane.style.mixBlendMode = environmentalBlendModes[config.blendMode] || 'normal';
    pane.style.pointerEvents = config.type === 'geojson' ? 'auto' : 'none';
}

function registerEnvironmentalLayer(config) {
    if (!config.layer) throw new Error(`Không thể đăng ký lớp “${config.name}” vì chưa có Leaflet layer.`);
    if (environmentalCompareState) window.clearEnvironmentalCompare(false);
    configureEnvironmentalPane(config);
    if (config.visible !== false) config.layer.addTo(map);
    environmentalOverlays.push(config);
    reorderEnvironmentalPanes();
    renderEnvironmentalOverlays();
    updateEnvironmentalCompareOptions();
    return config;
}

window.LayerManager = Object.freeze({
    add: registerEnvironmentalLayer,
    remove: id => {
        const config = environmentalOverlays.find(layer => layer.id === Number(id));
        if (!config || config.role === 'basemap') return false;
        if (environmentalCompareState &&
            (environmentalCompareState.leftId === config.id || environmentalCompareState.rightId === config.id)) {
            window.clearEnvironmentalCompare(false);
        }
        disposeEnvironmentalLayer(config);
        environmentalOverlays.splice(environmentalOverlays.indexOf(config), 1);
        if (config.role === 'aoi') {
            if (activeStudyArea === config.sourceLayer) activeStudyArea = null;
            if (activeStudyAreaLayerId === config.id) activeStudyAreaLayerId = null;
            drawnLayers = drawnLayers.filter(layer => layer !== config.sourceLayer);
            const setAoiButton = document.getElementById('workspace-set-aoi');
            if (setAoiButton) {
                setAoiButton.disabled = !drawnLayers.some(layer =>
                    layer instanceof L.Polygon && !(layer instanceof L.Rectangle));
            }
            renderStudyAreaStats();
        }
        reorderEnvironmentalPanes();
        renderEnvironmentalOverlays();
        updateEnvironmentalCompareOptions();
        return true;
    },
    toggle: (id, visible) => {
        const config = environmentalOverlays.find(layer => layer.id === Number(id));
        if (!config) return false;
        if (environmentalCompareState) window.clearEnvironmentalCompare(false);
        if (config.role === 'basemap') {
            if (!visible) return false;
            environmentalOverlays.filter(layer => layer.role === 'basemap').forEach(layer => {
                layer.visible = layer === config;
                if (layer.visible) layer.layer.addTo(map);
                else map.removeLayer(layer.layer);
            });
            currentLayer = config.basemapKey;
            updateBasemapSelection(currentLayer);
            renderEnvironmentalOverlays();
            updateMapStatus();
            return true;
        }
        config.visible = Boolean(visible);
        if (config.visible) config.layer.addTo(map);
        else map.removeLayer(config.layer);
        renderEnvironmentalOverlays();
        return true;
    },
    setOpacity: (id, opacity) => {
        const config = environmentalOverlays.find(layer => layer.id === Number(id));
        if (!config || !Number.isFinite(opacity) || opacity < 0 || opacity > 100) return false;
        config.opacity = opacity;
        if (config.type === 'geojson') config.layer.setStyle({ opacity: opacity / 100, fillOpacity: opacity / 100 * 0.55 });
        else config.layer.setOpacity(opacity / 100);
        renderEnvironmentalOverlays();
        return true;
    },
    setBlendMode: (id, blendMode) => {
        const config = environmentalOverlays.find(layer => layer.id === Number(id));
        if (!config || !Object.hasOwn(environmentalBlendModes, blendMode)) return false;
        config.blendMode = blendMode;
        const pane = map.getPane(config.paneName);
        if (pane) pane.style.mixBlendMode = environmentalBlendModes[blendMode];
        renderEnvironmentalOverlays();
        return true;
    },
    move: (id, direction) => {
        const config = environmentalOverlays.find(layer => layer.id === Number(id));
        if (!config || ![-1, 1].includes(direction)) return false;
        return moveEnvironmentalLayer(config, direction);
    },
    zoomTo: id => {
        const config = environmentalOverlays.find(layer => layer.id === Number(id));
        const bounds = config?.bounds || config?.layer?.getBounds?.();
        if (!bounds?.isValid?.()) return false;
        map.fitBounds(bounds, { maxZoom: 14, padding: [24, 24] });
        return true;
    },
    rename: (id, name) => {
        const config = environmentalOverlays.find(layer => layer.id === Number(id));
        const cleaned = String(name || '').trim().slice(0, 100);
        if (!config || !cleaned) return false;
        config.name = cleaned;
        renderEnvironmentalOverlays();
        updateEnvironmentalCompareOptions();
        return true;
    },
    isolate: id => {
        const target = environmentalOverlays.find(layer => layer.id === Number(id));
        if (!target) return false;
        if (target.role === 'basemap') return window.LayerManager.toggle(target.id, true);
        if (environmentalCompareState) window.clearEnvironmentalCompare(false);
        environmentalOverlays.forEach(config => {
            config.visible = config === target ||
                (config.role === 'basemap' && config.basemapKey === currentLayer);
            if (config.visible) config.layer.addTo(map);
            else map.removeLayer(config.layer);
        });
        renderEnvironmentalOverlays();
        return true;
    },
    duplicate: id => {
        const original = environmentalOverlays.find(layer => layer.id === Number(id));
        if (!original || (original.type !== 'wms' && original.type !== 'xyz' && !original.sourceData)) return false;
        const clone = {
            ...original,
            id: ++environmentalOverlayId,
            name: `${original.name} · bản sao`,
            source: 'user-duplicate',
            visible: true,
            errors: 0,
            paneName: undefined,
            role: undefined,
            sourceLayer: undefined,
            layer: null,
            objectUrl: undefined
        };
        configureEnvironmentalPane(clone);
        const linkProperty = original.source === 'ioc'
            ? 'stationCode'
            : original.source === 'gbif'
                ? 'gbifID'
                : null;
        clone.layer = clone.sourceData
            ? makeEnvironmentalGeoJsonLayer(clone.sourceData, clone.category, linkProperty, clone.paneName)
            : makeEnvironmentalLayer(clone);
        return Boolean(registerEnvironmentalLayer(clone));
    },
    getMetadata: id => {
        const config = environmentalOverlays.find(layer => layer.id === Number(id));
        if (!config) return null;
        return {
            id: config.id,
            name: config.name,
            type: config.type,
            category: config.category,
            role: config.role || 'data',
            source: config.sourceUrl || config.url || 'Tệp cục bộ',
            date: config.date || config.period || 'Không khai báo',
            crs: config.crs || 'Không khai báo',
            verticalDatum: config.verticalDatum || 'Không khai báo',
            featureCount: config.featureCount ?? null,
            temporalEnabled: Boolean(config.temporalEnabled)
        };
    },
    getVisibleLayers: () => environmentalOverlays.filter(config => config.visible).map(config => config.id)
});

function updateEnvironmentalCompareOptions() {
    const left = document.getElementById('environment-compare-left');
    const right = document.getElementById('environment-compare-right');
    if (!left || !right) return;
    const selectedLeft = left.value;
    const selectedRight = right.value;
    [left, right].forEach(select => {
        select.replaceChildren();
        environmentalOverlays.filter(config => config.role !== 'basemap').forEach(config => {
            const option = document.createElement('option');
            option.value = String(config.id);
            // Hidden layers stay selectable: exclusive raster mode hides all but one theme
            option.textContent = config.visible ? config.name : `${config.name} (đang ẩn)`;
            select.appendChild(option);
        });
    });
    const compareLayers = environmentalOverlays.filter(config => config.role !== 'basemap');
    if (compareLayers.some(config => String(config.id) === selectedLeft)) left.value = selectedLeft;
    if (compareLayers.some(config => String(config.id) === selectedRight)) right.value = selectedRight;
    const allIds = compareLayers.map(config => String(config.id));
    const visibleIds = compareLayers.filter(config => config.visible).map(config => String(config.id));
    const ordered = [...visibleIds, ...allIds.filter(id => !visibleIds.includes(id))];
    if (!allIds.includes(left.value)) left.value = ordered[0] || '';
    if (!allIds.includes(right.value) || right.value === left.value) {
        right.value = ordered.find(id => id !== left.value) || '';
    }
}

function updateEnvironmentalComparePosition() {
    if (!environmentalCompareState) return;
    const control = document.getElementById('environment-compare-position');
    const split = Number(control?.value || 50);
    const right = environmentalOverlays.find(config => config.id === environmentalCompareState.rightId);
    const pane = right && map.getPane(right.paneName);
    if (pane) pane.style.clipPath = `inset(0 ${100 - split}% 0 0)`;
}

window.toggleEnvironmentalCompare = function() {
    const leftId = Number(document.getElementById('environment-compare-left').value);
    const rightId = Number(document.getElementById('environment-compare-right').value);
    const left = environmentalOverlays.find(config => config.id === leftId && config.role !== 'basemap');
    const right = environmentalOverlays.find(config => config.id === rightId && config.role !== 'basemap');
    const status = document.getElementById('environment-compare-status');
    if (!left || !right || left === right) {
        if (status) status.textContent = 'Chọn hai lớp khác nhau đã nạp để so sánh.';
        return;
    }
    clearEnvironmentalCompare(false);
    environmentalCompareState = {
        leftId,
        rightId,
        savedVisibility: new Map(environmentalOverlays.map(config => [config.id, config.visible]))
    };
    environmentalOverlays.forEach(config => {
        config.visible = config.role === 'basemap'
            ? config.basemapKey === currentLayer
            : config === left || config === right;
        if (config.visible) config.layer.addTo(map);
        else map.removeLayer(config.layer);
    });
    updateEnvironmentalComparePosition();
    if (status) status.textContent = `Đang so sánh trực quan: ${left.name} và ${right.name}. Các lớp khác tạm ẩn; đây không phải phép toán raster.`;
    renderEnvironmentalOverlays();
};

window.clearEnvironmentalCompare = function(updateStatus = true) {
    environmentalOverlays.forEach(config => {
        const pane = config.paneName && map.getPane(config.paneName);
        if (pane) pane.style.clipPath = '';
    });
    const previousState = environmentalCompareState;
    environmentalCompareState = null;
    if (previousState?.savedVisibility) {
        environmentalOverlays.forEach(config => {
            const wasVisible = previousState.savedVisibility.get(config.id);
            if (wasVisible === undefined) return;
            config.visible = wasVisible;
            if (wasVisible) config.layer.addTo(map);
            else map.removeLayer(config.layer);
        });
        renderEnvironmentalOverlays();
    }
    if (updateStatus) {
        const status = document.getElementById('environment-compare-status');
        if (status) status.textContent = 'Đã tắt chế độ so sánh.';
    }
};

function applySynchronizedEnvironmentalYear(year) {
    if (!Number.isInteger(year)) return;
    window.environmentalSyncYear = year;
    // Sync hidden temporal layers too, so a layer switched on later already shows the slider year
    const temporal = environmentalOverlays.filter(config => config.temporalEnabled);
    const eligible = temporal.filter(config => config.visible);
    temporal.forEach(config => {
        const safeYear = Math.max(config.minYear || 2000, Math.min(year, new Date().getFullYear()));
        const [, month = '01', day = '01'] = (config.date || `${safeYear}-01-01`).split('-');
        const lastDay = new Date(Date.UTC(safeYear, Number(month), 0)).getUTCDate();
        const nextDate = `${safeYear}-${month}-${String(Math.min(Number(day), lastDay)).padStart(2, '0')}`;
        updateEnvironmentalLayerDate(config, nextDate);
    });
    const yearValue = document.getElementById('workspace-time-value');
    if (yearValue) yearValue.textContent = `${year} · ${eligible.length} lớp đang bật / ${temporal.length} lớp thời gian`;
    renderEnvironmentalOverlays();
}

window.stepEnvironmentalTime = function(step) {
    const slider = document.getElementById('workspace-time-slider');
    const nextYear = Math.max(Number(slider.min), Math.min(Number(slider.max), Number(slider.value) + step));
    slider.value = String(nextYear);
    applySynchronizedEnvironmentalYear(nextYear);
};

window.toggleEnvironmentalTimePlayback = function() {
    const button = document.querySelector('#workspace-time-title')?.parentElement?.parentElement?.querySelector('.workspace-button-row button:nth-child(2)');
    if (environmentalTimePlayback) {
        clearInterval(environmentalTimePlayback);
        environmentalTimePlayback = null;
        if (button) button.textContent = 'Phát';
        return;
    }
    if (!environmentalOverlays.some(config => config.visible && config.temporalEnabled)) {
        const value = document.getElementById('workspace-time-value');
        if (value) value.textContent = 'Chưa có lớp thời gian đang bật';
        return;
    }
    environmentalTimePlayback = window.setInterval(() => {
        const slider = document.getElementById('workspace-time-slider');
        if (Number(slider.value) >= Number(slider.max)) {
            window.toggleEnvironmentalTimePlayback();
            return;
        }
        window.stepEnvironmentalTime(1);
    }, 2000);
    if (button) button.textContent = 'Tạm dừng';
};

function sphericalPolygonArea(layer) {
    const earthRadius = 6371008.8;
    const geometry = layer.toGeoJSON().geometry;
    const polygons = geometry.type === 'Polygon'
        ? [geometry.coordinates]
        : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
    const ringArea = ring => {
        let area = 0;
        for (let index = 0; index < ring.length - 1; index += 1) {
            const [longitude, latitude] = ring[index];
            const [nextLongitudeValue, nextLatitudeValue] = ring[index + 1];
            area += (nextLongitudeValue - longitude) * Math.PI / 180 *
                (2 + Math.sin(latitude * Math.PI / 180) +
                    Math.sin(nextLatitudeValue * Math.PI / 180));
        }
        return Math.abs(area * earthRadius * earthRadius / 2);
    };
    return polygons.reduce((sum, polygon) => {
        if (!Array.isArray(polygon) || !polygon.length) return sum;
        const outerArea = ringArea(polygon[0]);
        const holeArea = polygon.slice(1).reduce((holeSum, ring) => holeSum + ringArea(ring), 0);
        return sum + Math.max(0, outerArea - holeArea);
    }, 0);
}

function approximatePolygonPerimeterMeters(layer) {
    const geometry = layer.toGeoJSON().geometry;
    const polygons = geometry.type === 'Polygon'
        ? [geometry.coordinates]
        : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
    return polygons.flat().reduce((total, ring) => {
        for (let index = 0; index < ring.length - 1; index += 1) {
            total += map.distance(
                L.latLng(ring[index][1], ring[index][0]),
                L.latLng(ring[index + 1][1], ring[index + 1][0])
            );
        }
        return total;
    }, 0);
}

function renderStudyAreaStats() {
    const panel = document.getElementById('workspace-aoi-stats');
    if (!panel) return;
    if (!activeStudyArea) {
        panel.textContent = 'Chưa chọn Study Area.';
        return;
    }
    const area = sphericalPolygonArea(activeStudyArea);
    const perimeter = approximatePolygonPerimeterMeters(activeStudyArea);
    panel.textContent = `AOI đang hoạt động · Diện tích xấp xỉ ${(area / 1000000).toFixed(3)} km² · Chu vi ${(perimeter / 1000).toFixed(2)} km · CRS WGS 84. Giá trị hình học tham khảo, không phải khảo sát địa chính.`;
}

function updateNdviAoiControl() {
    const checkbox = document.getElementById('environment-ndvi-use-aoi');
    const status = document.getElementById('environment-ndvi-aoi-status');
    if (!checkbox || !status) return;
    checkbox.disabled = !activeStudyArea;
    if (!activeStudyArea) {
        checkbox.checked = false;
        status.textContent = 'Chưa chọn AOI · chỉ số phổ tính trên toàn ảnh.';
        return;
    }
    status.textContent = checkbox.checked
        ? 'Đang bật · chỉ pixel có tâm trong AOI được thống kê và hiển thị.'
        : 'AOI sẵn sàng · chỉ số phổ hiện tính trên toàn ảnh.';
}

window.useLatestPolygonAsStudyArea = function() {
    const polygon = [...drawnLayers].reverse().find(layer => layer instanceof L.Polygon && !(layer instanceof L.Rectangle));
    if (!polygon) {
        setEnvironmentalStatus('Chưa có polygon vẽ thủ công để dùng làm AOI.', true);
        return;
    }
    if (activeStudyArea === polygon) return;
    if (activeStudyArea) window.clearStudyArea();

    const feature = polygon.toGeoJSON();
    const config = {
        id: ++environmentalOverlayId,
        name: 'Study Area · Polygon vẽ',
        category: 'other',
        type: 'geojson',
        source: 'manual-aoi',
        sourceUrl: 'Polygon vẽ trên bản đồ',
        date: '',
        opacity: 100,
        visible: true,
        errors: 0,
        layer: null,
        sourceData: feature,
        featureCount: 1,
        crs: 'EPSG:4326 (tọa độ bản đồ Leaflet)',
        verticalDatum: 'Không áp dụng',
        temporalEnabled: false,
        blendMode: 'normal',
        role: 'aoi',
        sourceLayer: polygon
    };
    configureEnvironmentalPane(config);
    config.layer = makeEnvironmentalGeoJsonLayer(feature, config.category, null, config.paneName);
    config.layer.setStyle({ color: '#764ba2', fillColor: '#764ba2', weight: 3, opacity: 1, fillOpacity: 0.16 });
    config.bounds = config.layer.getBounds();
    map.removeLayer(polygon);
    activeStudyArea = polygon;
    activeStudyAreaLayerId = config.id;
    registerEnvironmentalLayer(config);
    renderStudyAreaStats();
    updateNdviAoiControl();
    renderAnalysisReadiness();
    updateMapInspector(polygon.getBounds().getCenter());
};

window.clearStudyArea = function(restoreDrawing = true) {
    const sourceLayer = activeStudyArea;
    if (activeStudyAreaLayerId !== null) window.LayerManager.remove(activeStudyAreaLayerId);
    activeStudyArea = null;
    activeStudyAreaLayerId = null;
    if (restoreDrawing && sourceLayer) {
        if (!drawnLayers.includes(sourceLayer)) drawnLayers.push(sourceLayer);
        sourceLayer.addTo(map);
    }
    const setAoiButton = document.getElementById('workspace-set-aoi');
    if (setAoiButton) {
        setAoiButton.disabled = !drawnLayers.some(layer =>
            layer instanceof L.Polygon && !(layer instanceof L.Rectangle));
    }
    renderStudyAreaStats();
    updateNdviAoiControl();
    renderAnalysisReadiness();
};

window.exportStudyArea = function() {
    if (!activeStudyArea) {
        setEnvironmentalStatus('Chọn một polygon làm AOI trước khi xuất.', true);
        return;
    }
    const feature = activeStudyArea.toGeoJSON();
    feature.properties = {
        ...feature.properties,
        name: 'Study Area',
        area_sq_m_approx: sphericalPolygonArea(activeStudyArea),
        perimeter_m_approx: approximatePolygonPerimeterMeters(activeStudyArea)
    };
    downloadJSON({ type: 'FeatureCollection', features: [feature] }, 'webgis_study_area.geojson');
};

function updateMapInspector(latlng) {
    const panel = document.getElementById('workspace-inspector');
    if (!panel) return;
    const visible = environmentalOverlays.filter(config => config.visible && config.role !== 'basemap');
    const rows = [
        `Tọa độ: ${latlng.lat.toFixed(6)}, ${latlng.lng.toFixed(6)} · EPSG:4326`,
        `Lớp đang bật: ${visible.length ? visible.map(config => config.name).join(' · ') : 'không có lớp dữ liệu'}`,
        ...visible.map(config => {
            if (!config.analysisRaster) {
                return `${config.name}: N/A · nguồn hiện không cung cấp truy vấn giá trị pixel tại điểm.`;
            }
            const value = getLocalRasterValueAtPoint(config.analysisRaster, latlng);
            if (value === undefined) return `${config.name}: ngoài phạm vi raster.`;
            if (value === null) return `${config.name}: N/A · pixel NoData hoặc bị loại bởi mask AOI.`;
            return `${config.name}: ${config.analysisRaster.index} ${value.toFixed(4)}.`;
        })
    ];
    panel.textContent = rows.join('\n');
}

function getLocalRasterValueAtPoint(raster, latlng) {
    let coordinate = [latlng.lng, latlng.lat];
    if (raster.crs !== 'EPSG:4326') {
        if (!window.proj4) return null;
        const utmDefinitions = {
            'EPSG:32647': '+proj=utm +zone=47 +datum=WGS84 +units=m +no_defs +type=crs',
            'EPSG:32648': '+proj=utm +zone=48 +datum=WGS84 +units=m +no_defs +type=crs',
            'EPSG:32649': '+proj=utm +zone=49 +datum=WGS84 +units=m +no_defs +type=crs'
        };
        if (utmDefinitions[raster.crs]) proj4.defs(raster.crs, utmDefinitions[raster.crs]);
        coordinate = proj4('EPSG:4326', raster.crs, coordinate);
    }
    if (!coordinate.every(Number.isFinite)) return undefined;
    const columnPosition = (coordinate[0] - raster.origin[0]) / raster.resolution[0] *
        raster.width / raster.sourceWidth;
    const rowPosition = (coordinate[1] - raster.origin[1]) / raster.resolution[1] *
        raster.height / raster.sourceHeight;
    const column = raster.pixelIsPoint ? Math.round(columnPosition) : Math.floor(columnPosition);
    const row = raster.pixelIsPoint ? Math.round(rowPosition) : Math.floor(rowPosition);
    if (column < 0 || column >= raster.width || row < 0 || row >= raster.height) return undefined;
    const value = raster.values[row * raster.width + column];
    return Number.isFinite(value) ? value : null;
}

function getGeoJsonFeatures(data) {
    if (data?.type === 'FeatureCollection' && Array.isArray(data.features)) return data.features;
    if (data?.type === 'Feature') return [data];
    if (data?.type) return [{ type: 'Feature', geometry: data, properties: {} }];
    return [];
}

function isPointGeometry(geometry) {
    return geometry?.type === 'Point' || geometry?.type === 'MultiPoint';
}

function isLineGeometry(geometry) {
    return geometry?.type === 'LineString' || geometry?.type === 'MultiLineString';
}

function updateAoiPointSourceOptions() {
    const select = document.getElementById('workspace-point-source');
    const runButton = document.getElementById('workspace-run-point-aoi');
    const exportButton = document.getElementById('workspace-export-point-aoi');
    if (!select || !runButton || !exportButton) return;
    const previousValue = select.value;
    const sources = environmentalOverlays.filter(config =>
        config.type === 'geojson' &&
        config.role !== 'aoi' &&
        config.source !== 'aoi-vector-screen' &&
        config.sourceData &&
        getGeoJsonFeatures(config.sourceData).some(feature =>
            isPointGeometry(feature.geometry) || isLineGeometry(feature.geometry))
    );
    select.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = sources.length
        ? 'Chọn lớp có Point/MultiPoint hoặc LineString'
        : 'Chưa có lớp điểm / đường GeoJSON';
    select.appendChild(placeholder);
    sources.forEach(config => {
        const option = document.createElement('option');
        option.value = String(config.id);
        option.textContent = config.name;
        select.appendChild(option);
    });
    if (sources.some(config => String(config.id) === previousValue)) select.value = previousValue;
    select.disabled = sources.length === 0;
    const hasAoi = Boolean(activeStudyArea);
    runButton.disabled = !hasAoi || !select.value;
    const result = environmentalOverlays.some(config => config.source === 'aoi-vector-screen');
    exportButton.disabled = !result;
}

function updateAoiPolygonSourceOptions() {
    const sourceSelect = document.getElementById('workspace-polygon-aoi-source');
    if (!sourceSelect) return;
    const previousValue = sourceSelect.value;
    const sources = environmentalOverlays.filter(config =>
        config.type === 'geojson' &&
        config.role !== 'aoi' &&
        config.source !== 'aoi-vector-screen' &&
        config.sourceData &&
        declaresWgs84GeographicCrs(config.crs) &&
        getGeoJsonFeatures(config.sourceData).some(feature =>
            feature.geometry?.type === 'Polygon' || feature.geometry?.type === 'MultiPolygon')
    );
    sourceSelect.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = sources.length
        ? 'Chọn lớp ranh giới'
        : 'Chưa có lớp Polygon/MultiPolygon WGS 84';
    sourceSelect.appendChild(placeholder);
    sources.forEach(config => {
        const featureCount = getGeoJsonFeatures(config.sourceData).filter(feature =>
            feature.geometry?.type === 'Polygon' || feature.geometry?.type === 'MultiPolygon').length;
        const option = document.createElement('option');
        option.value = String(config.id);
        option.textContent = `${config.name} · ${featureCount} polygon`;
        sourceSelect.appendChild(option);
    });
    if (sources.some(config => String(config.id) === previousValue)) sourceSelect.value = previousValue;
    sourceSelect.disabled = sources.length === 0;
    updateAoiPolygonFeatureOptions();
}

function getPolygonFeatureLabel(feature, index) {
    const properties = feature.properties && typeof feature.properties === 'object'
        ? feature.properties
        : {};
    const propertyEntries = Object.entries(properties);
    const nameEntry = propertyEntries.find(([key, value]) =>
        /^(ten|name|tên)/i.test(key) && (typeof value === 'string' || typeof value === 'number'));
    const codeEntry = propertyEntries.find(([key, value]) =>
        /^(ma|code)/i.test(key) && (typeof value === 'string' || typeof value === 'number')) ||
        propertyEntries.find(([key, value]) =>
            /^(id|objectid)/i.test(key) && (typeof value === 'string' || typeof value === 'number'));
    const details = [nameEntry?.[1], codeEntry?.[1]]
        .filter(value => value !== undefined && value !== null && String(value).trim())
        .map(value => String(value).trim().slice(0, 70));
    return `${details.length ? details.join(' · ') : `Polygon ${index + 1}`} · #${index + 1}`;
}

function updateAoiPolygonFeatureOptions() {
    const sourceSelect = document.getElementById('workspace-polygon-aoi-source');
    const featureSelect = document.getElementById('workspace-polygon-aoi-feature');
    const useButton = document.getElementById('workspace-use-feature-aoi');
    const status = document.getElementById('workspace-polygon-aoi-status');
    if (!sourceSelect || !featureSelect || !useButton) return;
    const previousValue = featureSelect.value;
    const source = environmentalOverlays.find(config =>
        config.id === Number(sourceSelect.value));
    const features = source
        ? getGeoJsonFeatures(source.sourceData).map((feature, index) => ({ feature, index }))
            .filter(item => item.feature.geometry?.type === 'Polygon' ||
                item.feature.geometry?.type === 'MultiPolygon')
        : [];
    const availableFeatures = features.slice(0, 2000);
    featureSelect.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = availableFeatures.length
        ? 'Chọn polygon / đơn vị hành chính'
        : 'Lớp chưa có polygon';
    featureSelect.appendChild(placeholder);
    availableFeatures.forEach(({ feature, index }) => {
        const option = document.createElement('option');
        option.value = String(index);
        option.textContent = getPolygonFeatureLabel(feature, index);
        featureSelect.appendChild(option);
    });
    if (availableFeatures.some(item => String(item.index) === previousValue)) {
        featureSelect.value = previousValue;
    }
    featureSelect.disabled = availableFeatures.length === 0;
    useButton.disabled = !source || !featureSelect.value;
    if (status && features.length > availableFeatures.length) {
        status.textContent = `Hiển thị ${availableFeatures.length} trên ${features.length} polygon; nhập lớp con riêng nếu cần chọn phần còn lại.`;
    } else if (status && !activeStudyArea) {
        status.textContent = 'Chọn một polygon để dùng làm AOI; hỗ trợ Polygon/MultiPolygon có CRS WGS 84.';
    }
}

window.useSelectedPolygonFeatureAsStudyArea = function() {
    const sourceValue = document.getElementById('workspace-polygon-aoi-source')?.value || '';
    const featureValue = document.getElementById('workspace-polygon-aoi-feature')?.value || '';
    const sourceId = Number(sourceValue);
    const featureIndex = Number(featureValue);
    const source = environmentalOverlays.find(config => config.id === sourceId);
    const status = document.getElementById('workspace-polygon-aoi-status');
    const features = source ? getGeoJsonFeatures(source.sourceData) : [];
    const feature = features[featureIndex];
    try {
        if (!sourceValue || !featureValue || !source ||
            !declaresWgs84GeographicCrs(source.crs) || !feature ||
            !['Polygon', 'MultiPolygon'].includes(feature.geometry?.type)) {
            throw new Error('Chọn một feature Polygon/MultiPolygon từ lớp có CRS WGS 84.');
        }
        const rings = getAoiLinearRings(feature.geometry);
        let vertexCount = 0;
        rings.forEach(ring => {
            if (!Array.isArray(ring) || ring.length < 4) {
                throw new Error('Mọi vòng polygon phải có ít nhất 4 tọa độ.');
            }
            vertexCount += ring.length;
            if (vertexCount > 250000) {
                throw new Error('Polygon vượt giới hạn 250.000 tọa độ để dùng làm AOI.');
            }
            if (ring.some(position => !isValidGeographicPosition(position))) {
                throw new Error('Polygon chứa tọa độ không hợp lệ hoặc ngoài WGS 84 lon/lat.');
            }
            if (!positionsEqual(ring[0], ring[ring.length - 1])) {
                throw new Error('Vòng polygon chưa khép kín; kiểm tra hoặc sửa dữ liệu trước khi dùng làm AOI.');
            }
        });
        const sourceLayer = L.geoJSON(feature).getLayers()[0];
        if (!(sourceLayer instanceof L.Polygon)) {
            throw new Error('Không dựng được geometry polygon từ feature đã chọn.');
        }
        const label = getPolygonFeatureLabel(feature, featureIndex).replace(/ · #\d+$/, '');
        if (activeStudyArea) window.clearStudyArea();
        const config = {
            id: ++environmentalOverlayId,
            name: `AOI · ${label}`,
            category: 'other',
            type: 'geojson',
            role: 'aoi',
            source: 'imported-feature-aoi',
            sourceUrl: source.sourceUrl || source.name,
            date: source.date || '',
            period: source.period || '',
            opacity: 100,
            visible: true,
            errors: 0,
            layer: null,
            sourceData: feature,
            featureCount: 1,
            crs: source.crs,
            verticalDatum: 'Không áp dụng',
            temporalEnabled: false,
            blendMode: 'normal',
            sourceLayer
        };
        configureEnvironmentalPane(config);
        config.layer = makeEnvironmentalGeoJsonLayer(feature, config.category, null, config.paneName);
        config.layer.setStyle({ color: '#764ba2', fillColor: '#764ba2', weight: 3, opacity: 1, fillOpacity: 0.16 });
        config.bounds = config.layer.getBounds();
        activeStudyArea = sourceLayer;
        activeStudyAreaLayerId = config.id;
        registerEnvironmentalLayer(config);
        if (config.bounds.isValid()) map.fitBounds(config.bounds, { maxZoom: 12, padding: [24, 24] });
        if (status) status.textContent = `AOI đã lấy từ “${source.name}” · ${label}. Kiểm tra ranh giới, CRS và quy mô trước khi diễn giải phân tích.`;
        renderStudyAreaStats();
        updateNdviAoiControl();
        renderAnalysisReadiness();
        updateMapInspector(config.bounds.getCenter());
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        if (status) status.textContent = `Không thể dùng polygon làm AOI: ${reason}`;
        setEnvironmentalStatus(`Không thể dùng polygon làm AOI: ${reason}`, true);
    }
};

function pointInLinearRing(point, ring) {
    const [x, y] = point;
    let inside = false;
    for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
        const [xi, yi] = ring[index];
        const [xj, yj] = ring[previous];
        const cross = (x - xi) * (yj - yi) - (y - yi) * (xj - xi);
        const onSegment = Math.abs(cross) <= 1e-10 &&
            x >= Math.min(xi, xj) - 1e-10 && x <= Math.max(xi, xj) + 1e-10 &&
            y >= Math.min(yi, yj) - 1e-10 && y <= Math.max(yi, yj) + 1e-10;
        if (onSegment) return 0;
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) {
            inside = !inside;
        }
    }
    return inside ? 1 : -1;
}

function pointInPolygonCoordinates(point, polygon) {
    if (!Array.isArray(polygon) || !Array.isArray(polygon[0]) || polygon[0].length < 4) return false;
    const outer = pointInLinearRing(point, polygon[0]);
    if (outer < 0) return false;
    return !polygon.slice(1).some(ring => pointInLinearRing(point, ring) === 1);
}

function pointInAoi(point, geometry) {
    if (geometry.type === 'Polygon') return pointInPolygonCoordinates(point, geometry.coordinates);
    if (geometry.type === 'MultiPolygon') {
        return geometry.coordinates.some(polygon => pointInPolygonCoordinates(point, polygon));
    }
    throw new Error('AOI cần có geometry Polygon hoặc MultiPolygon.');
}

function summarizeNumericFeatureProperties(features) {
    const summaries = new Map();
    features.forEach(feature => {
        const properties = feature.properties;
        if (!properties || typeof properties !== 'object' || Array.isArray(properties)) return;
        Object.entries(properties).forEach(([key, value]) => {
            if (typeof value !== 'number' || !Number.isFinite(value)) return;
            const summary = summaries.get(key) || {
                count: 0,
                sum: 0,
                minimum: Infinity,
                maximum: -Infinity
            };
            summary.count += 1;
            summary.sum += value;
            summary.minimum = Math.min(summary.minimum, value);
            summary.maximum = Math.max(summary.maximum, value);
            summaries.set(key, summary);
        });
    });
    const sorted = [...summaries.entries()].sort(([first], [second]) => first.localeCompare(second));
    const limit = 50;
    return {
        featureWeighting: 'Một giá trị cho mỗi feature kết quả; không trọng số theo số điểm, chiều dài hoặc diện tích.',
        fieldCount: summaries.size,
        omittedFieldCount: Math.max(0, sorted.length - limit),
        fields: sorted.slice(0, limit).map(([key, summary]) => ({
            key,
            count: summary.count,
            mean: summary.sum / summary.count,
            minimum: summary.minimum,
            maximum: summary.maximum
        }))
    };
}

function renderAoiVectorNumericSummary(summary) {
    const panel = document.getElementById('workspace-point-aoi-summary');
    if (!panel) return;
    panel.replaceChildren();
    if (!summary || !summary.fields.length) {
        panel.textContent = 'Không có thuộc tính số hữu hạn để tổng hợp trong kết quả.';
        return;
    }
    const heading = document.createElement('strong');
    heading.textContent = `Thống kê ${summary.fields.length} / ${summary.fieldCount} trường số · mỗi feature kết quả có trọng số như nhau`;
    panel.appendChild(heading);
    const table = document.createElement('table');
    const thead = document.createElement('thead');
    const headerRow = document.createElement('tr');
    ['Thuộc tính', 'n', 'Min', 'TB', 'Max'].forEach(label => {
        const cell = document.createElement('th');
        cell.scope = 'col';
        cell.textContent = label;
        headerRow.appendChild(cell);
    });
    thead.appendChild(headerRow);
    const tbody = document.createElement('tbody');
    summary.fields.forEach(field => {
        const row = document.createElement('tr');
        const keyCell = document.createElement('td');
        keyCell.textContent = field.key;
        row.appendChild(keyCell);
        [field.count.toLocaleString('vi-VN'), field.minimum.toLocaleString('vi-VN'), field.mean.toLocaleString('vi-VN', { maximumFractionDigits: 4 }), field.maximum.toLocaleString('vi-VN')].forEach(value => {
            const cell = document.createElement('td');
            cell.textContent = value;
            row.appendChild(cell);
        });
        tbody.appendChild(row);
    });
    table.append(thead, tbody);
    panel.appendChild(table);
    if (summary.omittedFieldCount) {
        const note = document.createElement('p');
        note.textContent = `Đã ẩn ${summary.omittedFieldCount} trường số khác để giữ giao diện gọn; toàn bộ thống kê được giữ trong metadata xuất.`;
        panel.appendChild(note);
    }
}

window.exportRasterAnalysisReport = function(layerId) {
    const config = environmentalOverlays.find(layer =>
        layer.id === Number(layerId) &&
        ['local-ndvi', 'local-spectral-index', 'local-ndvi-change', 'local-spectral-index-change'].includes(layer.source) &&
        layer.analysisMetadata && layer.statistics);
    if (!config) {
        setEnvironmentalStatus('Không tìm thấy metadata phân tích raster để xuất.', true);
        return;
    }
    const report = {
        format: 'webgis-raster-analysis-report',
        version: 1,
        layer: {
            name: config.name,
            source: config.source,
            crs: config.crs,
            createdAt: config.analysisMetadata.createdAt
        },
        method: config.analysisMetadata,
        statistics: config.statistics,
        interpretation: 'Kết quả sàng lọc pixel trên lưới đã lấy mẫu; không xác nhận nguyên nhân môi trường và không thay thế kiểm định hiện trường.'
    };
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    downloadFile(blob, `webgis-raster-report-${config.id}.json`);
    setEnvironmentalStatus(`Đã xuất báo cáo metadata và thống kê cho “${config.name}”.`);
};

window.exportRasterDisplayPng = function(layerId) {
    const config = environmentalOverlays.find(layer =>
        layer.id === Number(layerId) &&
        ['local-ndvi', 'local-spectral-index', 'local-ndvi-change', 'local-spectral-index-change'].includes(layer.source) &&
        layer.displayBlob instanceof Blob);
    if (!config) {
        setEnvironmentalStatus('Không tìm thấy ảnh raster hiển thị để xuất.', true);
        return;
    }
    downloadFile(config.displayBlob, `webgis-display-${config.id}.png`);
    setEnvironmentalStatus(`Đã xuất PNG hiển thị cho “${config.name}”. PNG chỉ là ảnh màu, không chứa tọa độ hoặc giá trị pixel phân tích.`);
};

function getAoiLinearRings(geometry) {
    if (geometry.type === 'Polygon') return geometry.coordinates;
    if (geometry.type === 'MultiPolygon') return geometry.coordinates.flat();
    throw new Error('AOI cần có geometry Polygon hoặc MultiPolygon.');
}

function segmentRingIntersectionParameters(start, end, ring) {
    const [ax, ay] = start;
    const [bx, by] = end;
    const rx = bx - ax;
    const ry = by - ay;
    const segmentLengthSquared = rx * rx + ry * ry;
    if (segmentLengthSquared === 0) return [];
    const intersections = [];
    for (let index = 0; index < ring.length - 1; index += 1) {
        const [cx, cy] = ring[index];
        const [dx, dy] = ring[index + 1];
        const sx = dx - cx;
        const sy = dy - cy;
        const denominator = rx * sy - ry * sx;
        const qpx = cx - ax;
        const qpy = cy - ay;
        if (Math.abs(denominator) > 1e-12) {
            const t = (qpx * sy - qpy * sx) / denominator;
            const u = (qpx * ry - qpy * rx) / denominator;
            if (t >= -1e-10 && t <= 1 + 1e-10 && u >= -1e-10 && u <= 1 + 1e-10) {
                intersections.push(Math.max(0, Math.min(1, t)));
            }
        } else if (Math.abs(qpx * ry - qpy * rx) <= 1e-10) {
            const t1 = (qpx * rx + qpy * ry) / segmentLengthSquared;
            const t2 = ((dx - ax) * rx + (dy - ay) * ry) / segmentLengthSquared;
            [t1, t2].forEach(t => {
                if (t >= -1e-10 && t <= 1 + 1e-10) intersections.push(Math.max(0, Math.min(1, t)));
            });
        }
    }
    return intersections;
}

function interpolatePosition(start, end, ratio) {
    return [
        start[0] + (end[0] - start[0]) * ratio,
        start[1] + (end[1] - start[1]) * ratio
    ];
}

function positionsEqual(first, second) {
    return Math.abs(first[0] - second[0]) <= 1e-9 &&
        Math.abs(first[1] - second[1]) <= 1e-9;
}

function clipLineToAoi(line, geometry) {
    if (!Array.isArray(line) || line.length < 2) return [];
    const rings = getAoiLinearRings(geometry);
    const pieces = [];
    let current = [];
    const flush = () => {
        if (current.length > 1) pieces.push(current);
        current = [];
    };

    for (let index = 0; index < line.length - 1; index += 1) {
        const start = line[index];
        const end = line[index + 1];
        const ratios = [0, 1];
        rings.forEach(ring => ratios.push(...segmentRingIntersectionParameters(start, end, ring)));
        ratios.sort((first, second) => first - second);
        const uniqueRatios = ratios.filter((ratio, ratioIndex) =>
            ratioIndex === 0 || Math.abs(ratio - ratios[ratioIndex - 1]) > 1e-10);

        for (let ratioIndex = 0; ratioIndex < uniqueRatios.length - 1; ratioIndex += 1) {
            const fromRatio = uniqueRatios[ratioIndex];
            const toRatio = uniqueRatios[ratioIndex + 1];
            if (toRatio - fromRatio <= 1e-12) continue;
            const midpoint = interpolatePosition(start, end, (fromRatio + toRatio) / 2);
            if (!pointInAoi(midpoint, geometry)) {
                flush();
                continue;
            }
            const clippedStart = interpolatePosition(start, end, fromRatio);
            const clippedEnd = interpolatePosition(start, end, toRatio);
            if (!current.length) current.push(clippedStart);
            else if (!positionsEqual(current[current.length - 1], clippedStart)) {
                flush();
                current.push(clippedStart);
            }
            if (!positionsEqual(current[current.length - 1], clippedEnd)) current.push(clippedEnd);
        }
    }
    flush();
    return pieces;
}

function isValidGeographicPosition(position) {
    return Array.isArray(position) && position.length >= 2 &&
        Number.isFinite(position[0]) && Number.isFinite(position[1]) &&
        Math.abs(position[0]) <= 180 && Math.abs(position[1]) <= 90;
}

function declaresWgs84GeographicCrs(crs) {
    return typeof crs === 'string' &&
        /(?:EPSG(?::|::|\/0\/)\s*4326(?:$|[^\d])|urn:ogc:def:crs:EPSG::4326|^4326(?:$|\s))/i.test(crs);
}

function geographicLineLengthMeters(line) {
    let length = 0;
    for (let index = 0; index < line.length - 1; index += 1) {
        length += map.distance(
            L.latLng(line[index][1], line[index][0]),
            L.latLng(line[index + 1][1], line[index + 1][0])
        );
    }
    return length;
}

window.runAoiVectorAnalysis = function() {
    const status = document.getElementById('workspace-point-aoi-status');
    const summaryPanel = document.getElementById('workspace-point-aoi-summary');
    if (summaryPanel) summaryPanel.replaceChildren();
    const sourceId = Number(document.getElementById('workspace-point-source')?.value);
    const source = environmentalOverlays.find(config => config.id === sourceId);
    if (!activeStudyArea || !source || !source.sourceData) {
        if (status) status.textContent = 'Chọn AOI đang hoạt động và lớp GeoJSON có Point/MultiPoint hoặc LineString.';
        return;
    }
    if (!declaresWgs84GeographicCrs(source.crs)) {
        if (status) status.textContent = `Không thể phân tích “${source.name}”: lớp khai báo CRS “${source.crs}”. Chuyển đổi dữ liệu sang WGS 84 / EPSG:4326 trước.`;
        return;
    }

    try {
        const aoiFeature = activeStudyArea.toGeoJSON();
        const aoiGeometry = aoiFeature.geometry;
        const features = getGeoJsonFeatures(source.sourceData);
        if (features.length > 25000) {
            throw new Error('Lớp GeoJSON vượt giới hạn xử lý 25.000 đối tượng.');
        }
        const pointFeatures = features.filter(feature => isPointGeometry(feature.geometry));
        const lineFeatures = features.filter(feature => isLineGeometry(feature.geometry));
        if (!pointFeatures.length && !lineFeatures.length) {
            throw new Error('Lớp đã chọn không có Feature Point, MultiPoint, LineString hoặc MultiLineString.');
        }

        let processedPositionCount = 0;
        let matchedPointCount = 0;
        let matchedLineFeatureCount = 0;
        let matchedLineLengthMeters = 0;
        const matchedFeatures = [];
        pointFeatures.forEach(feature => {
            const geometry = feature.geometry;
            const coordinates = geometry.type === 'Point' ? [geometry.coordinates] : geometry.coordinates;
            if (!Array.isArray(coordinates)) {
                throw new Error('Tọa độ điểm không có cấu trúc GeoJSON hợp lệ.');
            }
            processedPositionCount += coordinates.length;
            if (processedPositionCount > 250000) {
                throw new Error('Lớp vượt giới hạn xử lý 250.000 vị trí điểm/đường.');
            }
            if (coordinates.some(point => !isValidGeographicPosition(point))) {
                throw new Error('Có tọa độ điểm không hợp lệ hoặc không nằm trong phạm vi kinh độ/vĩ độ.');
            }
            const matchedCoordinates = coordinates.filter(point => pointInAoi(point, aoiGeometry));
            if (!matchedCoordinates.length) return;
            matchedPointCount += matchedCoordinates.length;
            matchedFeatures.push({
                type: 'Feature',
                ...(feature.id !== undefined ? { id: feature.id } : {}),
                geometry: geometry.type === 'Point'
                    ? { type: 'Point', coordinates: matchedCoordinates[0] }
                    : { type: 'MultiPoint', coordinates: matchedCoordinates },
                properties: feature.properties && typeof feature.properties === 'object'
                    ? feature.properties
                    : {}
            });
        });
        lineFeatures.forEach(feature => {
            const geometry = feature.geometry;
            const inputLines = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates;
            if (!Array.isArray(inputLines)) {
                throw new Error('Đường không có cấu trúc GeoJSON hợp lệ.');
            }
            inputLines.forEach(line => {
                if (!Array.isArray(line) || line.length < 2) {
                    throw new Error('LineString/MultiLineString phải có ít nhất hai đỉnh.');
                }
                processedPositionCount += line.length;
                if (processedPositionCount > 250000) {
                    throw new Error('Lớp vượt giới hạn xử lý 250.000 vị trí điểm/đường.');
                }
                if (line.some(position => !isValidGeographicPosition(position))) {
                    throw new Error('Có tọa độ đường không hợp lệ hoặc không nằm trong phạm vi WGS 84 lon/lat.');
                }
            });
            const clippedLines = inputLines.flatMap(line => clipLineToAoi(line, aoiGeometry));
            if (!clippedLines.length) return;
            matchedLineFeatureCount += 1;
            matchedLineLengthMeters += clippedLines.reduce((sum, line) => sum + geographicLineLengthMeters(line), 0);
            matchedFeatures.push({
                type: 'Feature',
                ...(feature.id !== undefined ? { id: feature.id } : {}),
                geometry: clippedLines.length === 1
                    ? { type: 'LineString', coordinates: clippedLines[0] }
                    : { type: 'MultiLineString', coordinates: clippedLines },
                properties: feature.properties && typeof feature.properties === 'object'
                    ? feature.properties
                    : {}
            });
        });

        const numericAttributeSummary = summarizeNumericFeatureProperties(matchedFeatures);
        const analysisMetadata = {
            operation: 'Point/MultiPoint containment and LineString/MultiLineString clipping by AOI',
            sourceName: source.name,
            sourceCrs: source.crs || 'Không khai báo',
            inputFeatureCount: features.length,
            pointFeatureCount: pointFeatures.length,
            lineFeatureCount: lineFeatures.length,
            ignoredFeatureCount: features.length - pointFeatures.length - lineFeatures.length,
            matchedFeatureCount: matchedFeatures.length,
            matchedPointCount,
            processedPositionCount,
            matchedLineFeatureCount,
            matchedLineLengthMeters,
            numericAttributeSummary,
            aoiName: 'AOI đang hoạt động',
            aoiGeometry,
            createdAt: new Date().toISOString(),
            method: 'Point/MultiPoint được kiểm tra bao phủ bởi Polygon/MultiPolygon; LineString được chia tại giao điểm với các vòng AOI, giữ các đoạn có trung điểm nằm trong AOI. Điểm/đoạn trên biên được tính là giao cắt. Chiều dài dùng khoảng cách geodesic xấp xỉ của Leaflet trên WGS 84.',
            limitations: 'Chỉ xử lý tối đa 25.000 feature / 250.000 vị trí điểm; không cắt polygon, không biến đổi hoặc xác minh CRS thực, thuật toán cắt đường dùng mặt phẳng kinh/vĩ độ (không hỗ trợ kinh tuyến 180°), không kiểm tra topology AOI, không xử lý cao độ Z, không hiệu chỉnh sai số vị trí hoặc đánh giá tính đại diện của mẫu. Thống kê thuộc tính số được tính theo từng feature kết quả, không trọng số theo số điểm/chiều dài/diện tích và không phải chỉ số môi trường.'
        };
        const resultData = { type: 'FeatureCollection', features: matchedFeatures };
        const config = {
            id: ++environmentalOverlayId,
            name: `Trong AOI · ${source.name}`,
            category: source.category,
            type: 'geojson',
            role: 'analysis-result',
            source: 'aoi-vector-screen',
            sourceUrl: source.sourceUrl || source.name,
            date: '',
            period: '',
            opacity: 90,
            visible: true,
            errors: 0,
            featureCount: matchedFeatures.length,
            featureLabel: 'đối tượng giao AOI',
            crs: 'EPSG:4326',
            verticalDatum: 'Không áp dụng',
            temporalEnabled: false,
            blendMode: 'normal',
            sourceData: resultData,
            analysisMetadata,
            layer: null
        };
        configureEnvironmentalPane(config);
        config.layer = makeEnvironmentalGeoJsonLayer(resultData, config.category, null, config.paneName);
        config.bounds = config.layer.getBounds();
        if (!config.bounds.isValid()) config.bounds = null;
        environmentalOverlays
            .filter(layer => layer.source === 'aoi-vector-screen')
            .forEach(layer => window.LayerManager.remove(layer.id));
        registerEnvironmentalLayer(config);
        renderAoiVectorNumericSummary(numericAttributeSummary);
        if (status) {
            status.textContent = `${matchedPointCount.toLocaleString('vi-VN')} điểm thuộc AOI; ${matchedLineFeatureCount.toLocaleString('vi-VN')} đối tượng đường được cắt với tổng chiều dài xấp xỉ ${(matchedLineLengthMeters / 1000).toFixed(3)} km; ${matchedFeatures.length.toLocaleString('vi-VN')} đối tượng kết quả, tổng hợp ${numericAttributeSummary.fieldCount} trường số, bỏ qua ${analysisMetadata.ignoredFeatureCount.toLocaleString('vi-VN')} hình học khác. Thống kê thuộc tính không suy ra mật độ, tính đại diện, sai số vị trí hoặc quan hệ nhân quả.`;
        }
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        if (status) status.textContent = `Không thể chạy phân tích vector theo AOI: ${reason}`;
        setEnvironmentalStatus(`Không thể chạy phân tích vector theo AOI: ${reason}`, true);
    }
};

window.runPointAoiAnalysis = window.runAoiVectorAnalysis;

window.exportAoiVectorResult = function() {
    const result = [...environmentalOverlays].reverse().find(config => config.source === 'aoi-vector-screen');
    if (!result) {
        setEnvironmentalStatus('Chưa có kết quả phân tích vector theo AOI để xuất.', true);
        return;
    }
    downloadJSON({
        type: 'FeatureCollection',
        name: result.name,
        metadata: result.analysisMetadata,
        features: result.sourceData.features
    }, 'webgis_aoi_vector_screening.geojson');
};

window.exportPointAoiResult = window.exportAoiVectorResult;

function updateEnvironmentalPerformanceWarning() {
    const warning = document.getElementById('workspace-performance-warning');
    if (!warning) return;
    const visible = environmentalOverlays.filter(config => config.visible && config.role !== 'basemap');
    const remote = visible.filter(config => config.type === 'wms' || config.type === 'xyz');
    const messages = [];
    if (visible.length > environmentalPerformanceBudget.visibleLayers) {
        messages.push(`${visible.length} lớp đang bật`);
    }
    if (remote.length > environmentalPerformanceBudget.remoteTileLayers) {
        messages.push(`${remote.length} lớp tile/WMS có thể tạo nhiều yêu cầu mạng`);
    }
    warning.hidden = messages.length === 0;
    warning.textContent = messages.length
        ? `Cảnh báo tải bản đồ: ${messages.join(' và ')}. Cân nhắc tắt lớp ngoài vùng quan tâm hoặc giảm độ phân giải; không có lớp nào bị xóa tự động.`
        : '';
}

function reorderEnvironmentalPanes() {
    environmentalOverlays.forEach((config, index) => {
        if (config.role === 'basemap') return;
        const pane = config.paneName && map.getPane(config.paneName);
        if (pane) pane.style.zIndex = String(410 + index);
    });
}

function moveEnvironmentalLayer(config, direction) {
    if (config.role === 'basemap') return false;
    const currentIndex = environmentalOverlays.indexOf(config);
    const nextIndex = currentIndex + direction;
    if (currentIndex < 0 || nextIndex < 0 || nextIndex >= environmentalOverlays.length) return false;
    [environmentalOverlays[currentIndex], environmentalOverlays[nextIndex]] =
        [environmentalOverlays[nextIndex], environmentalOverlays[currentIndex]];
    reorderEnvironmentalPanes();
    renderEnvironmentalOverlays();
    updateEnvironmentalCompareOptions();
    return true;
}

function moveEnvironmentalLayerTo(config, targetIndex) {
    if (config.role === 'basemap' || environmentalOverlays[targetIndex]?.role === 'basemap') return false;
    const currentIndex = environmentalOverlays.indexOf(config);
    if (currentIndex < 0 || targetIndex < 0 || targetIndex >= environmentalOverlays.length) return false;
    if (environmentalCompareState) window.clearEnvironmentalCompare(false);
    environmentalOverlays.splice(currentIndex, 1);
    environmentalOverlays.splice(currentIndex < targetIndex ? targetIndex - 1 : targetIndex, 0, config);
    reorderEnvironmentalPanes();
    renderEnvironmentalOverlays();
    return true;
}

function updateWorkspaceLayerMetrics() {
    const total = document.getElementById('workspace-layer-count');
    const visible = document.getElementById('workspace-visible-count');
    const region = document.getElementById('workspace-region-name');
    if (total) total.textContent = String(environmentalOverlays.length);
    if (visible) visible.textContent = String(environmentalOverlays.filter(config => config.visible).length);
    if (region) region.textContent = document.getElementById('environment-region')?.selectedOptions[0]?.textContent || 'Vùng bản đồ';
}

function disposeEnvironmentalLayer(config) {
    map.removeLayer(config.layer);
    if (config.objectUrl) URL.revokeObjectURL(config.objectUrl);
}

window.clearEnvironmentalOverlays = function() {
    window.clearEnvironmentalCompare(false);
    if (activeStudyAreaLayerId !== null) window.clearStudyArea(false);
    const overlays = environmentalOverlays.filter(config => config.role !== 'basemap');
    overlays.forEach(disposeEnvironmentalLayer);
    environmentalOverlays.splice(0, environmentalOverlays.length,
        ...environmentalOverlays.filter(config => config.role === 'basemap'));
    renderEnvironmentalOverlays();
    updateEnvironmentalCompareOptions();
    setEnvironmentalStatus('Đã xóa các lớp phủ có thể xóa; bản đồ nền được giữ nguyên.');
};

function makeEnvironmentalLayer(config) {
    const url = getEnvironmentalTileUrl(config);
    const attribution = escapeEnvironmentalHtml(config.name);
    if (config.type === 'wms') {
        const parameters = {
            layers: config.layerName,
            format: 'image/png',
            transparent: true,
            version: '1.1.1',
            attribution,
            opacity: config.opacity / 100,
            pane: config.paneName
        };
        if (config.timeParameter) {
            parameters[config.timeParameter] = getEnvironmentalTimeValue(config.timeParameter, config.date);
        }
        return L.tileLayer.wms(url, parameters);
    }
    return L.tileLayer(url, {
        attribution,
        opacity: config.opacity / 100,
        pane: config.paneName,
        maxZoom: 19,
        maxNativeZoom: config.maxNativeZoom || 19
    });
}

function getEnvironmentalTileUrl(config) {
    return config.url
        .replace(/\{year\}/g, config.date.slice(0, 4))
        .replace(/\{month\}/g, config.date.slice(0, 7))
        .replace(/\{date\}/g, config.date);
}

window.addEnvironmentalServiceLayer = function() {
    try {
        const type = document.getElementById('environment-type').value;
        const name = document.getElementById('environment-name').value.trim();
        const category = document.getElementById('environment-category').value;
        const url = validateEnvironmentalUrl(document.getElementById('environment-url').value);
        const date = getEnvironmentalDate();
        const layerName = document.getElementById('environment-layer-name').value.trim();
        const timeParameter = document.getElementById('environment-time-param').value.trim();

        if (!name) throw new Error('Vui lòng nhập tên lớp.');
        if (type === 'wms' && !layerName) throw new Error('WMS cần tên lớp lấy từ GetCapabilities của máy chủ.');
        if (timeParameter && !/^[A-Za-z][A-Za-z0-9_.:-]*$/.test(timeParameter)) {
            throw new Error('Tên tham số thời gian không hợp lệ.');
        }

        const config = {
            id: ++environmentalOverlayId,
            name,
            category,
            type,
            url,
            layerName,
            timeParameter,
            date,
            opacity: 70,
            visible: true,
            layer: null,
            errors: 0,
            temporalEnabled: supportsEnvironmentalTime({ type, timeParameter, url }),
            minYear: /VIIRS|SNPP/i.test(name + layerName) ? 2012 : 2000,
            blendMode: 'normal',
            verticalDatum: document.getElementById('environment-datum').value
        };
        if (type === 'wms' && !timeParameter) config.temporalEnabled = false;
        configureEnvironmentalPane(config);
        config.layer = makeEnvironmentalLayer(config);
        config.layer.on('tileerror', () => {
            config.errors += 1;
            renderEnvironmentalOverlays();
            setEnvironmentalStatus(`Không tải được ô bản đồ của “${config.name}”. Kiểm tra URL, tên lớp, ngày, quyền truy cập và hỗ trợ CORS của máy chủ.`);
        });
        registerEnvironmentalLayer(config);
        reorderEnvironmentalPanes();
        renderEnvironmentalOverlays();
        setEnvironmentalStatus(`Đã thêm “${name}” (${date}). Lớp được tải theo ô bản đồ, không cần xử lý ảnh toàn vùng.`);
    } catch (error) {
        setEnvironmentalStatus(error.message, true);
    }
};

window.addEnvironmentalGeoJson = async function(event) {
    const input = event.target;
    const file = input.files && input.files[0];
    if (!file) return;

    try {
        if (file.size > 25 * 1024 * 1024) {
            throw new Error('GeoJSON vượt giới hạn 25 MB để tránh làm chậm trình duyệt.');
        }
        const data = JSON.parse(await file.text());
        const isFeatureCollection = data && data.type === 'FeatureCollection' && Array.isArray(data.features);
        const isFeature = data && data.type === 'Feature';
        const isGeometry = data && ['Point', 'MultiPoint', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon', 'GeometryCollection'].includes(data.type);
        if (!isFeatureCollection && !isFeature && !isGeometry) {
            throw new Error('Tệp phải là GeoJSON FeatureCollection, Feature hoặc Geometry hợp lệ.');
        }
        if (isFeatureCollection && data.features.length > 25000) {
            throw new Error('GeoJSON vượt giới hạn 25.000 đối tượng để bảo đảm bản đồ phản hồi tốt.');
        }
        const category = document.getElementById('environment-category').value;
        const color = environmentalColors[category] || environmentalColors.other;
        const config = {
            id: ++environmentalOverlayId,
            name: file.name,
            category,
            type: 'geojson',
            source: 'local-import',
            sourceUrl: file.name,
            date: '',
            opacity: 80,
            visible: true,
            errors: 0,
            layer: null,
            verticalDatum: document.getElementById('environment-datum').value,
            blendMode: 'normal',
            featureCount: isFeatureCollection ? data.features.length : 1,
            crs: typeof data.crs?.properties?.name === 'string'
                ? data.crs.properties.name
                : 'EPSG:4326 (GeoJSON RFC 7946; verify source)'
        };
        config.sourceData = data;
        configureEnvironmentalPane(config);
        config.layer = L.geoJSON(data, {
            pane: config.paneName,
            style: () => ({ color, weight: 2, opacity: 0.9, fillColor: color, fillOpacity: 0.35 }),
            pointToLayer: (feature, latlng) => L.circleMarker(latlng, {
                radius: 6,
                color,
                weight: 1.5,
                opacity: 0.9,
                fillColor: color,
                fillOpacity: 0.7,
                pane: config.paneName
            }),
            onEachFeature: (feature, featureLayer) => {
                const properties = feature.properties;
                if (!properties || typeof properties !== 'object') return;
                const popup = document.createElement('div');
                Object.entries(properties).slice(0, 10).forEach(([key, value]) => {
                    const row = document.createElement('div');
                    const label = document.createElement('strong');
                    label.textContent = `${key}: `;
                    row.append(label, document.createTextNode(String(value).slice(0, 180)));
                    popup.appendChild(row);
                });
                if (popup.childElementCount) featureLayer.bindPopup(popup);
            }
        });
        config.bounds = config.layer.getBounds();
        registerEnvironmentalLayer(config);
        reorderEnvironmentalPanes();
        const bounds = config.layer.getBounds();
        if (bounds.isValid()) map.fitBounds(bounds, { maxZoom: 14, padding: [24, 24] });
        renderEnvironmentalOverlays();
        setEnvironmentalStatus(`Đã thêm GeoJSON “${file.name}”. Đối tượng được hiển thị cục bộ trên trình duyệt.`);
    } catch (error) {
        setEnvironmentalStatus(`Không thể thêm GeoJSON: ${error.message}`, true);
    } finally {
        input.value = '';
    }
};

const localSpectralIndices = {
    NDVI: {
        name: 'NDVI',
        roles: ['Red', 'NIR'],
        formula: '(NIR - Red) / (NIR + Red)',
        evaluate: ([red, nir]) => (nir - red) / (nir + red)
    },
    NDWI: {
        name: 'NDWI',
        roles: ['Green', 'NIR'],
        formula: '(Green - NIR) / (Green + NIR)',
        evaluate: ([green, nir]) => (green - nir) / (green + nir)
    },
    NDMI: {
        name: 'NDMI',
        roles: ['NIR', 'SWIR'],
        formula: '(NIR - SWIR) / (NIR + SWIR)',
        evaluate: ([nir, swir]) => (nir - swir) / (nir + swir)
    },
    NDBI: {
        name: 'NDBI',
        roles: ['SWIR', 'NIR'],
        formula: '(SWIR - NIR) / (SWIR + NIR)',
        evaluate: ([swir, nir]) => (swir - nir) / (swir + nir)
    },
    EVI: {
        name: 'EVI',
        roles: ['Red', 'NIR', 'Blue'],
        formula: '2.5 * (NIR - Red) / (NIR + 6 * Red - 7.5 * Blue + 1)',
        evaluate: ([red, nir, blue]) => 2.5 * (nir - red) / (nir + 6 * red - 7.5 * blue + 1)
    }
};

window.updateLocalRasterIndexInputs = function() {
    const indexName = document.getElementById('environment-raster-index')?.value || 'NDVI';
    const index = localSpectralIndices[indexName];
    if (!index) return;
    const roleLabels = [
        ['band-a-label', 'scale-a-label', 'offset-a-label'],
        ['band-b-label', 'scale-b-label', 'offset-b-label']
    ];
    roleLabels.forEach(([bandId, scaleId, offsetId], rolePosition) => {
        const role = index.roles[rolePosition];
        document.getElementById(`environment-raster-${bandId}`).textContent =
            `Băng ${role} (số thứ tự từ 1)`;
        document.getElementById(`environment-raster-${scaleId}`).textContent = `${role} · scale`;
        document.getElementById(`environment-raster-${offsetId}`).textContent = `${role} · offset`;
    });
    const needsThirdBand = index.roles.length === 3;
    document.getElementById('environment-raster-band-c-fields').hidden = !needsThirdBand;
    if (needsThirdBand) {
        document.querySelector('#environment-raster-band-c-fields .environment-label').textContent =
            `Băng ${index.roles[2]} (số thứ tự từ 1)`;
        document.getElementById('environment-raster-band-c-scale').previousElementSibling.textContent =
            `${index.roles[2]} · scale`;
        document.getElementById('environment-raster-band-c-offset').previousElementSibling.textContent =
            `${index.roles[2]} · offset`;
    }
    document.getElementById('environment-raster-threshold-label').textContent =
        `Ngưỡng tham chiếu ${index.name} (tỷ lệ pixel dưới ngưỡng)`;
    document.querySelector('.environment-raster-analysis > summary').textContent =
        `Tính ${index.name} từ GeoTIFF đa băng`;
    document.getElementById('environment-ndvi-run').textContent =
        `Tính ${index.name} và thêm lớp kết quả`;
    document.querySelector('.environment-ndvi-change > summary').textContent =
        `So sánh ${index.name} giữa hai thời điểm`;
    document.getElementById('environment-ndvi-change-run').textContent =
        `Tính chênh lệch ${index.name}`;
    const changeThreshold = document.getElementById('environment-ndvi-change-threshold');
    changeThreshold.max = indexName === 'EVI' ? '4' : '2';
    if (Number(changeThreshold.value) > Number(changeThreshold.max)) {
        changeThreshold.value = changeThreshold.max;
    }
};

window.runLocalNdviAnalysis = async function() {
    const input = document.getElementById('environment-ndvi-file');
    const file = input.files && input.files[0];
    const status = document.getElementById('environment-ndvi-status');
    const runButton = document.getElementById('environment-ndvi-run');
    const useAoi = document.getElementById('environment-ndvi-use-aoi').checked;
    const aoiStatus = document.getElementById('environment-ndvi-aoi-status');
    if (!file) {
        status.textContent = 'Chọn một tệp GeoTIFF đa băng trước khi chạy.';
        status.classList.add('is-error');
        return;
    }
    if (!window.GeoTIFF || !window.proj4) {
        status.textContent = 'Không tải được thư viện GeoTIFF/proj4 cần thiết. Kiểm tra kết nối rồi tải lại trang.';
        status.classList.add('is-error');
        return;
    }

    runButton.disabled = true;
    status.classList.remove('is-error');
    status.textContent = 'Đang đọc raster và tính chỉ số…';
    let outputUrl = '';
    try {
        if (file.size > 300 * 1024 * 1024) {
            throw new Error('Tệp vượt giới hạn 300 MB để phân tích an toàn trong trình duyệt.');
        }
        const indexName = document.getElementById('environment-raster-index').value;
        const indexDefinition = localSpectralIndices[indexName];
        if (!indexDefinition) throw new Error('Chọn một chỉ số phổ được hỗ trợ.');
        const bandInputs = [
            document.getElementById('environment-ndvi-red-band'),
            document.getElementById('environment-ndvi-nir-band'),
            document.getElementById('environment-raster-band-c')
        ];
        const bandIndices = indexDefinition.roles.map((_, rolePosition) => Number(bandInputs[rolePosition].value) - 1);
        const threshold = Number(document.getElementById('environment-ndvi-threshold').value);
        const bandScales = [
            Number(document.getElementById('environment-ndvi-red-scale').value),
            Number(document.getElementById('environment-ndvi-nir-scale').value),
            Number(document.getElementById('environment-raster-band-c-scale').value)
        ].slice(0, indexDefinition.roles.length);
        const bandOffsets = [
            Number(document.getElementById('environment-ndvi-red-offset').value),
            Number(document.getElementById('environment-ndvi-nir-offset').value),
            Number(document.getElementById('environment-raster-band-c-offset').value)
        ].slice(0, indexDefinition.roles.length);
        if (bandIndices.some(band => !Number.isInteger(band) || band < 0) ||
            new Set(bandIndices).size !== bandIndices.length) {
            throw new Error(`Chọn ${indexDefinition.roles.length} băng khác nhau theo vai trò ${indexDefinition.roles.join(', ')}; thứ tự bắt đầu từ 1.`);
        }
        if (!Number.isFinite(threshold) || threshold < -1 || threshold > 1) {
            throw new Error('Ngưỡng tham chiếu chỉ số phải nằm trong khoảng từ -1 đến 1.');
        }
        if (![...bandScales, ...bandOffsets].every(Number.isFinite)) {
            throw new Error('Hệ số scale/offset phải là số hữu hạn.');
        }

        const tiff = await GeoTIFF.fromBlob(file);
        const image = await tiff.getImage();
        const samplesPerPixel = image.getSamplesPerPixel();
        if (samplesPerPixel < bandIndices.length || bandIndices.some(band => band >= samplesPerPixel)) {
            throw new Error(`GeoTIFF có ${samplesPerPixel} băng; kiểm tra các băng ${indexDefinition.roles.join(', ')} đã chọn.`);
        }
        const [sourceWidth, sourceHeight] = [image.getWidth(), image.getHeight()];
        const scale = Math.min(1, 1200 / Math.max(sourceWidth, sourceHeight));
        const width = Math.max(1, Math.round(sourceWidth * scale));
        const height = Math.max(1, Math.round(sourceHeight * scale));
        const rasterValues = await image.readRasters({
            samples: bandIndices,
            width,
            height,
            interleave: true
        });
        if (!ArrayBuffer.isView(rasterValues) || rasterValues.length !== width * height * bandIndices.length) {
            throw new Error(`Không đọc được dữ liệu ${bandIndices.length} băng ở định dạng pixel-interleaved.`);
        }

        const crsInput = document.getElementById('environment-ndvi-crs').value;
        const utmDefinitions = {
            'EPSG:32647': '+proj=utm +zone=47 +datum=WGS84 +units=m +no_defs +type=crs',
            'EPSG:32648': '+proj=utm +zone=48 +datum=WGS84 +units=m +no_defs +type=crs',
            'EPSG:32649': '+proj=utm +zone=49 +datum=WGS84 +units=m +no_defs +type=crs'
        };
        const geoKeys = image.getGeoKeys();
        const embeddedEpsg = geoKeys.ProjectedCSTypeGeoKey || geoKeys.GeographicTypeGeoKey;
        const embeddedCrs = embeddedEpsg ? `EPSG:${embeddedEpsg}` : '';
        const supportedCrs = ['EPSG:32647', 'EPSG:32648', 'EPSG:32649', 'EPSG:4326', 'EPSG:3857'];
        const sourceCrs = crsInput === 'auto'
            ? supportedCrs.includes(embeddedCrs) ? embeddedCrs : ''
            : crsInput;
        if (!sourceCrs) {
            throw new Error('Không nhận dạng được CRS GeoTIFF. Chọn hệ tọa độ đúng của tệp trong danh sách.');
        }
        if (utmDefinitions[sourceCrs]) proj4.defs(sourceCrs, utmDefinitions[sourceCrs]);
        const directory = image.getFileDirectory();
        const transform = directory.ModelTransformation;
        if (transform && (Math.abs(transform[1]) > 1e-12 || Math.abs(transform[4]) > 1e-12)) {
            throw new Error('Raster có lưới xoay/skew; hiện chỉ hỗ trợ lưới north-up không xoay.');
        }
        const origin = image.getOrigin();
        const resolution = image.getResolution();
        if (!origin || !resolution || ![origin[0], origin[1], resolution[0], resolution[1]].every(Number.isFinite) ||
            resolution[0] === 0 || resolution[1] === 0) {
            throw new Error('GeoTIFF thiếu geotransform north-up hợp lệ để định vị pixel.');
        }
        const pixelIsPoint = geoKeys.GTRasterTypeGeoKey === 2;
        const aoiGeometry = useAoi ? activeStudyArea?.toGeoJSON().geometry : null;
        if (useAoi && !aoiGeometry) {
            throw new Error('Không còn AOI hoạt động để giới hạn phép tính chỉ số phổ.');
        }

        const noDataValue = image.getGDALNoData?.();
        const noData = noDataValue === null || noDataValue === undefined || noDataValue === ''
            ? NaN
            : Number(noDataValue);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d', { alpha: true });
        if (!context) throw new Error('Trình duyệt không tạo được vùng đệm ảnh để dựng lớp kết quả.');
        const pixels = context.createImageData(width, height);
        const analysisValues = new Float32Array(width * height);
        analysisValues.fill(NaN);
        let validPixels = 0;
        let lowPixels = 0;
        let sum = 0;
        let minimum = Infinity;
        let maximum = -Infinity;
        let pixelsInAoi = 0;
        const validIndexRange = indexName === 'EVI' ? 2 : 1.01;

        for (let index = 0; index < width * height; index += 1) {
            if (aoiGeometry) {
                const column = index % width;
                const row = Math.floor(index / width);
                const sourceColumn = (column + (pixelIsPoint ? 0 : 0.5)) * sourceWidth / width;
                const sourceRow = (row + (pixelIsPoint ? 0 : 0.5)) * sourceHeight / height;
                const coordinate = [
                    origin[0] + sourceColumn * resolution[0],
                    origin[1] + sourceRow * resolution[1]
                ];
                const geographic = sourceCrs === 'EPSG:4326'
                    ? coordinate
                    : proj4(sourceCrs, 'EPSG:4326', coordinate);
                if (!geographic.every(Number.isFinite) || !pointInAoi(geographic, aoiGeometry)) continue;
                pixelsInAoi += 1;
            }
            const rawBands = bandIndices.map((_, bandPosition) =>
                Number(rasterValues[index * bandIndices.length + bandPosition]));
            if (rawBands.some(value => !Number.isFinite(value) ||
                (Number.isFinite(noData) && value === noData))) continue;
            const calibratedBands = rawBands.map((value, bandPosition) =>
                value * bandScales[bandPosition] + bandOffsets[bandPosition]);
            const value = indexDefinition.evaluate(calibratedBands);
            if (!Number.isFinite(value) || Math.abs(value) > validIndexRange) continue;
            analysisValues[index] = value;
            const offset = index * 4;
            if (value < threshold) {
                pixels.data[offset] = 218;
                pixels.data[offset + 1] = 105;
                pixels.data[offset + 2] = 56;
            } else {
                const intensity = Math.round(125 + Math.max(0, Math.min(1, (value - threshold) / Math.max(1e-9, 1 - threshold))) * 70);
                pixels.data[offset] = Math.round(230 - intensity * 0.75);
                pixels.data[offset + 1] = intensity;
                pixels.data[offset + 2] = 82;
            }
            pixels.data[offset + 3] = 205;
            validPixels += 1;
            if (value < threshold) lowPixels += 1;
            sum += value;
            minimum = Math.min(minimum, value);
            maximum = Math.max(maximum, value);
        }
        if (!validPixels) {
            throw new Error(aoiGeometry && pixelsInAoi === 0
                ? `AOI không giao với raster ở độ phân giải phân tích; không có kết quả ${indexName} trong vùng đã chọn.`
                : aoiGeometry
                    ? `AOI có pixel raster nhưng không có pixel ${indexName} hợp lệ; kiểm tra NoData, scale/offset và băng đã chọn.`
                : `Không tìm thấy pixel ${indexName} hợp lệ; kiểm tra NoData, scale/offset và băng đã chọn.`);
        }
        context.putImageData(pixels, 0, 0);

        const [minX, minY, maxX, maxY] = image.getBoundingBox();
        const sourceCorners = [[minX, minY], [minX, maxY], [maxX, minY], [maxX, maxY]];
        const geographicCorners = sourceCrs === 'EPSG:4326'
            ? sourceCorners
            : sourceCorners.map(corner => proj4(sourceCrs, 'EPSG:4326', corner));
        const longitudes = geographicCorners.map(corner => corner[0]);
        const latitudes = geographicCorners.map(corner => corner[1]);
        if (![...longitudes, ...latitudes].every(Number.isFinite) ||
            Math.min(...latitudes) < -90 || Math.max(...latitudes) > 90) {
            throw new Error('Không thể chuyển phạm vi raster sang WGS 84. Kiểm tra hệ tọa độ đã chọn.');
        }
        const bounds = [
            [Math.min(...latitudes), Math.min(...longitudes)],
            [Math.max(...latitudes), Math.max(...longitudes)]
        ];
        const blob = await new Promise((resolve, reject) => {
            canvas.toBlob(result => result ? resolve(result) : reject(new Error(`Không dựng được ảnh kết quả ${indexName}.`)), 'image/png');
        });
        outputUrl = URL.createObjectURL(blob);
        const config = {
            id: ++environmentalOverlayId,
            name: `${indexName} · ${file.name}`,
            category: 'ecosystem',
            type: 'raster',
            source: 'local-spectral-index',
            date: '',
            opacity: 85,
            visible: true,
            errors: 0,
            featureCount: validPixels,
            featureLabel: 'pixel hợp lệ',
            temporalEnabled: false,
            blendMode: 'normal',
            verticalDatum: 'Không áp dụng',
            objectUrl: outputUrl,
            displayBlob: blob,
            layer: null,
            crs: sourceCrs,
            analysisRaster: {
                index: indexName,
                values: analysisValues,
                width,
                height,
                sourceWidth,
                sourceHeight,
                origin,
                resolution,
                pixelIsPoint
            },
            statistics: {
                mean: sum / validPixels,
                minimum,
                maximum,
                acceptedRange: [-validIndexRange, validIndexRange],
                lowPercent: lowPixels / validPixels * 100,
                threshold,
                aoiLimited: Boolean(aoiGeometry),
                pixelsInAoi: aoiGeometry ? pixelsInAoi : null
            },
            analysisMetadata: {
                index: indexName,
                formula: indexDefinition.formula,
                acceptedValueRange: [-validIndexRange, validIndexRange],
                bandRoles: Object.fromEntries(indexDefinition.roles.map((role, rolePosition) =>
                    [role, {
                        band: bandIndices[rolePosition] + 1,
                        scale: bandScales[rolePosition],
                        offset: bandOffsets[rolePosition]
                    }])),
                method: `${indexName} = ${indexDefinition.formula}; pixel-center AOI mask when enabled.`,
                sourceName: file.name,
                createdAt: new Date().toISOString(),
                bandIndices: bandIndices.map(band => band + 1),
                threshold,
                sourceWidth,
                sourceHeight,
                outputWidth: width,
                outputHeight: height,
                downsampleScaleX: sourceWidth / width,
                downsampleScaleY: sourceHeight / height,
                crs: sourceCrs,
                aoiLimited: Boolean(aoiGeometry),
                limitations: 'Downsampled to at most 1,200 pixels per side; only supported north-up grids and CRS. Pixel counts are not area estimates. Band order, calibration/scale-offset, sensor comparability and atmospheric correction are not independently validated. No cloud masking or field validation.'
            }
        };
        configureEnvironmentalPane(config);
        config.layer = L.imageOverlay(outputUrl, bounds, {
            opacity: config.opacity / 100,
            pane: config.paneName,
            interactive: false
        });
        config.bounds = L.latLngBounds(bounds);
        registerEnvironmentalLayer(config);
        map.fitBounds(bounds, { maxZoom: 13, padding: [24, 24] });

        const lowPercent = lowPixels / validPixels * 100;
        const scopeLabel = aoiGeometry ? `trong AOI (${pixelsInAoi.toLocaleString('vi-VN')} pixel được xét)` : 'trên toàn ảnh';
        status.textContent = `${indexName} · ${validPixels.toLocaleString('vi-VN')} pixel hợp lệ ${scopeLabel} · trung bình ${(sum / validPixels).toFixed(3)} · min/max ${minimum.toFixed(2)} / ${maximum.toFixed(2)} · ${lowPercent.toFixed(1)}% pixel dưới ngưỡng tham chiếu ${threshold.toFixed(2)}. Lớp kết quả đã thêm vào bản đồ.`;
        aoiStatus.textContent = aoiGeometry
            ? `Kết quả chỉ gồm tâm pixel nằm trong AOI · ${validPixels.toLocaleString('vi-VN')} pixel hợp lệ.`
            : activeStudyArea ? 'AOI sẵn sàng · kết quả mới tính trên toàn ảnh.' : `Chưa chọn AOI · ${indexName} tính trên toàn ảnh.`;
        setEnvironmentalStatus(`Đã tính ${indexName} cục bộ từ ${file.name} ${aoiGeometry ? 'trong AOI' : 'trên toàn ảnh'}. ${lowPercent.toFixed(1)}% pixel dưới ngưỡng tham chiếu ${threshold.toFixed(2)}; đây là vùng sàng lọc cần xác minh, không phải chẩn đoán hiện trường.`);
        outputUrl = '';
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        status.textContent = `Không thể tính chỉ số phổ: ${reason}`;
        status.classList.add('is-error');
    } finally {
        if (outputUrl) URL.revokeObjectURL(outputUrl);
        runButton.disabled = false;
    }
};

window.runLocalNdviChangeAnalysis = async function() {
    const firstFile = document.getElementById('environment-ndvi-change-first').files?.[0];
    const secondFile = document.getElementById('environment-ndvi-change-second').files?.[0];
    const firstDate = document.getElementById('environment-ndvi-change-first-date').value;
    const secondDate = document.getElementById('environment-ndvi-change-second-date').value;
    const threshold = Number(document.getElementById('environment-ndvi-change-threshold').value);
    const status = document.getElementById('environment-ndvi-change-status');
    const runButton = document.getElementById('environment-ndvi-change-run');
    const useAoi = document.getElementById('environment-ndvi-use-aoi').checked;
    if (!firstFile || !secondFile) {
        status.textContent = 'Chọn đủ GeoTIFF cho thời điểm gốc và thời điểm so sánh.';
        status.classList.add('is-error');
        return;
    }
    const indexName = document.getElementById('environment-raster-index').value;
    const indexDefinition = localSpectralIndices[indexName];
    if (!indexDefinition) {
        status.textContent = 'Chọn một chỉ số phổ được hỗ trợ trước khi so sánh.';
        status.classList.add('is-error');
        return;
    }
    if (!firstDate || !secondDate || firstDate >= secondDate) {
        status.textContent = 'Chọn ngày hợp lệ; ngày thời điểm so sánh phải sau ngày thời điểm gốc.';
        status.classList.add('is-error');
        return;
    }
    const maximumDifference = indexName === 'EVI' ? 4 : 2;
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > maximumDifference) {
        status.textContent = `Ngưỡng chênh lệch ${indexName} phải nằm trong khoảng từ 0 đến ${maximumDifference}.`;
        status.classList.add('is-error');
        return;
    }
    if (useAoi && !activeStudyArea) {
        status.textContent = 'Không còn AOI hoạt động để giới hạn phép so sánh.';
        status.classList.add('is-error');
        return;
    }
    if (!window.GeoTIFF || !window.proj4) {
        status.textContent = 'Không tải được thư viện GeoTIFF/proj4 cần thiết. Kiểm tra kết nối rồi tải lại trang.';
        status.classList.add('is-error');
        return;
    }

    runButton.disabled = true;
    status.classList.remove('is-error');
    status.textContent = 'Đang đọc hai raster và tính chênh lệch…';
    let outputUrl = '';
    try {
        if (firstFile.size > 300 * 1024 * 1024 || secondFile.size > 300 * 1024 * 1024 ||
            firstFile.size + secondFile.size > 300 * 1024 * 1024) {
            throw new Error('Tổng dung lượng hai GeoTIFF không được vượt quá 300 MB để phân tích trong trình duyệt.');
        }
        const bandInputs = [
            document.getElementById('environment-ndvi-red-band'),
            document.getElementById('environment-ndvi-nir-band'),
            document.getElementById('environment-raster-band-c')
        ];
        const bandIndices = indexDefinition.roles.map((_, rolePosition) =>
            Number(bandInputs[rolePosition].value) - 1);
        const bandScales = [
            Number(document.getElementById('environment-ndvi-red-scale').value),
            Number(document.getElementById('environment-ndvi-nir-scale').value),
            Number(document.getElementById('environment-raster-band-c-scale').value)
        ].slice(0, indexDefinition.roles.length);
        const bandOffsets = [
            Number(document.getElementById('environment-ndvi-red-offset').value),
            Number(document.getElementById('environment-ndvi-nir-offset').value),
            Number(document.getElementById('environment-raster-band-c-offset').value)
        ].slice(0, indexDefinition.roles.length);
        if (bandIndices.some(band => !Number.isInteger(band) || band < 0) ||
            new Set(bandIndices).size !== bandIndices.length) {
            throw new Error(`Chọn băng hợp lệ và khác nhau theo các vai trò ${indexDefinition.roles.join(', ')}.`);
        }
        if (![...bandScales, ...bandOffsets].every(Number.isFinite)) {
            throw new Error('Hệ số scale/offset phải là số hữu hạn.');
        }

        const [firstTiff, secondTiff] = await Promise.all([
            GeoTIFF.fromBlob(firstFile),
            GeoTIFF.fromBlob(secondFile)
        ]);
        const [firstImage, secondImage] = await Promise.all([
            firstTiff.getImage(),
            secondTiff.getImage()
        ]);
        const firstBands = firstImage.getSamplesPerPixel();
        const secondBands = secondImage.getSamplesPerPixel();
        if (bandIndices.some(band => band >= firstBands || band >= secondBands)) {
            throw new Error(`Hai GeoTIFF phải có đủ các băng ${indexDefinition.roles.join(', ')} đã chọn.`);
        }
        if (firstImage.getWidth() !== secondImage.getWidth() ||
            firstImage.getHeight() !== secondImage.getHeight()) {
            throw new Error('Hai raster khác kích thước; cần cùng lưới pixel, không tự nội suy hoặc đăng ký ảnh.');
        }

        const crsSelection = document.getElementById('environment-ndvi-crs').value;
        const supportedCrs = ['EPSG:32647', 'EPSG:32648', 'EPSG:32649', 'EPSG:4326', 'EPSG:3857'];
        const sourceCrsFor = image => {
            const keys = image.getGeoKeys();
            const embeddedEpsg = keys.ProjectedCSTypeGeoKey || keys.GeographicTypeGeoKey;
            const embedded = embeddedEpsg ? `EPSG:${embeddedEpsg}` : '';
            return crsSelection === 'auto'
                ? supportedCrs.includes(embedded) ? embedded : ''
                : crsSelection;
        };
        const firstCrs = sourceCrsFor(firstImage);
        const secondCrs = sourceCrsFor(secondImage);
        if (!firstCrs || !secondCrs) {
            throw new Error('Không nhận dạng được CRS của một trong hai GeoTIFF; khai báo CRS đúng trước khi so sánh.');
        }
        if (firstCrs !== secondCrs) {
            throw new Error(`CRS không tương thích (${firstCrs} và ${secondCrs}); chưa hỗ trợ chuyển đổi lưới khi so sánh.`);
        }

        const utmDefinitions = {
            'EPSG:32647': '+proj=utm +zone=47 +datum=WGS84 +units=m +no_defs +type=crs',
            'EPSG:32648': '+proj=utm +zone=48 +datum=WGS84 +units=m +no_defs +type=crs',
            'EPSG:32649': '+proj=utm +zone=49 +datum=WGS84 +units=m +no_defs +type=crs'
        };
        if (utmDefinitions[firstCrs]) proj4.defs(firstCrs, utmDefinitions[firstCrs]);
        const gridFor = image => {
            const directory = image.getFileDirectory();
            const transform = directory.ModelTransformation;
            if (transform && (Math.abs(transform[1]) > 1e-12 || Math.abs(transform[4]) > 1e-12)) {
                throw new Error('Raster có lưới xoay/skew; hiện chỉ hỗ trợ lưới north-up không xoay.');
            }
            const origin = image.getOrigin();
            const resolution = image.getResolution();
            if (!origin || !resolution ||
                ![origin[0], origin[1], resolution[0], resolution[1]].every(Number.isFinite) ||
                resolution[0] === 0 || resolution[1] === 0) {
                throw new Error('GeoTIFF thiếu geotransform north-up hợp lệ.');
            }
            return {
                origin,
                resolution,
                pixelIsPoint: image.getGeoKeys().GTRasterTypeGeoKey === 2
            };
        };
        const firstGrid = gridFor(firstImage);
        const secondGrid = gridFor(secondImage);
        const sameCoordinate = (first, second, tolerance) =>
            Math.abs(first - second) <= Math.max(Math.abs(tolerance) * 1e-8, 1e-9);
        if (firstGrid.pixelIsPoint !== secondGrid.pixelIsPoint ||
            !firstGrid.origin.slice(0, 2).every((value, index) =>
                sameCoordinate(value, secondGrid.origin[index], firstGrid.resolution[index])) ||
            !firstGrid.resolution.slice(0, 2).every((value, index) =>
                sameCoordinate(value, secondGrid.resolution[index], value))) {
            throw new Error('Hai raster không đồng đăng ký (origin/resolution/pixel convention khác nhau); không thể tính chênh lệch đáng tin cậy.');
        }

        const sourceWidth = firstImage.getWidth();
        const sourceHeight = firstImage.getHeight();
        const scale = Math.min(1, 1200 / Math.max(sourceWidth, sourceHeight));
        const width = Math.max(1, Math.round(sourceWidth * scale));
        const height = Math.max(1, Math.round(sourceHeight * scale));
        const readOptions = { samples: bandIndices, width, height, interleave: true };
        const [firstValues, secondValues] = await Promise.all([
            firstImage.readRasters(readOptions),
            secondImage.readRasters(readOptions)
        ]);
        if (![firstValues, secondValues].every(values =>
            ArrayBuffer.isView(values) && values.length === width * height * bandIndices.length)) {
            throw new Error(`Không đọc được ${bandIndices.length} băng pixel-interleaved từ cả hai GeoTIFF.`);
        }

        const firstNoDataValue = firstImage.getGDALNoData?.();
        const secondNoDataValue = secondImage.getGDALNoData?.();
        const firstNoData = firstNoDataValue === null || firstNoDataValue === undefined || firstNoDataValue === ''
            ? NaN
            : Number(firstNoDataValue);
        const secondNoData = secondNoDataValue === null || secondNoDataValue === undefined || secondNoDataValue === ''
            ? NaN
            : Number(secondNoDataValue);
        const aoiGeometry = useAoi ? activeStudyArea.toGeoJSON().geometry : null;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d', { alpha: true });
        if (!context) throw new Error('Trình duyệt không tạo được vùng đệm ảnh kết quả.');
        const pixels = context.createImageData(width, height);
        const analysisValues = new Float32Array(width * height);
        analysisValues.fill(NaN);
        let validPixels = 0;
        let pixelsInAoi = 0;
        let decreaseCount = 0;
        let increaseCount = 0;
        let sum = 0;
        let minimum = Infinity;
        let maximum = -Infinity;
        const validIndexRange = indexName === 'EVI' ? 2 : 1.01;

        for (let index = 0; index < width * height; index += 1) {
            if (aoiGeometry) {
                const column = index % width;
                const row = Math.floor(index / width);
                const sourceColumn = (column + (firstGrid.pixelIsPoint ? 0 : 0.5)) * sourceWidth / width;
                const sourceRow = (row + (firstGrid.pixelIsPoint ? 0 : 0.5)) * sourceHeight / height;
                const coordinate = [
                    firstGrid.origin[0] + sourceColumn * firstGrid.resolution[0],
                    firstGrid.origin[1] + sourceRow * firstGrid.resolution[1]
                ];
                const geographic = firstCrs === 'EPSG:4326'
                    ? coordinate
                    : proj4(firstCrs, 'EPSG:4326', coordinate);
                if (!geographic.every(Number.isFinite) || !pointInAoi(geographic, aoiGeometry)) continue;
                pixelsInAoi += 1;
            }

            const firstBandsAtPixel = bandIndices.map((_, bandPosition) =>
                Number(firstValues[index * bandIndices.length + bandPosition]));
            const secondBandsAtPixel = bandIndices.map((_, bandPosition) =>
                Number(secondValues[index * bandIndices.length + bandPosition]));
            if (firstBandsAtPixel.some(value => !Number.isFinite(value) ||
                (Number.isFinite(firstNoData) && value === firstNoData)) ||
                secondBandsAtPixel.some(value => !Number.isFinite(value) ||
                    (Number.isFinite(secondNoData) && value === secondNoData))) continue;
            const calibratedFirstBands = firstBandsAtPixel.map((value, bandPosition) =>
                value * bandScales[bandPosition] + bandOffsets[bandPosition]);
            const calibratedSecondBands = secondBandsAtPixel.map((value, bandPosition) =>
                value * bandScales[bandPosition] + bandOffsets[bandPosition]);
            const firstIndex = indexDefinition.evaluate(calibratedFirstBands);
            const secondIndex = indexDefinition.evaluate(calibratedSecondBands);
            if (![firstIndex, secondIndex].every(Number.isFinite) ||
                Math.abs(firstIndex) > validIndexRange || Math.abs(secondIndex) > validIndexRange) continue;
            const delta = Math.max(-maximumDifference, Math.min(maximumDifference, secondIndex - firstIndex));
            analysisValues[index] = delta;
            const offset = index * 4;
            if (delta < -threshold) {
                pixels.data[offset] = 190;
                pixels.data[offset + 1] = 55;
                pixels.data[offset + 2] = 48;
                decreaseCount += 1;
            } else if (delta > threshold) {
                pixels.data[offset] = 35;
                pixels.data[offset + 1] = 135;
                pixels.data[offset + 2] = 83;
                increaseCount += 1;
            } else {
                pixels.data[offset] = 210;
                pixels.data[offset + 1] = 180;
                pixels.data[offset + 2] = 75;
            }
            pixels.data[offset + 3] = 210;
            validPixels += 1;
            sum += delta;
            minimum = Math.min(minimum, delta);
            maximum = Math.max(maximum, delta);
        }
        if (!validPixels) {
            throw new Error(aoiGeometry && pixelsInAoi === 0
                ? 'AOI không giao với raster ở độ phân giải phân tích.'
                : aoiGeometry
                    ? `AOI có pixel raster nhưng không có pixel ${indexName} hợp lệ ở cả hai thời điểm.`
                    : `Không tìm thấy pixel ${indexName} hợp lệ chung giữa hai thời điểm.`);
        }
        context.putImageData(pixels, 0, 0);

        const [minX, minY, maxX, maxY] = firstImage.getBoundingBox();
        const sourceCorners = [[minX, minY], [minX, maxY], [maxX, minY], [maxX, maxY]];
        const geographicCorners = firstCrs === 'EPSG:4326'
            ? sourceCorners
            : sourceCorners.map(corner => proj4(firstCrs, 'EPSG:4326', corner));
        const longitudes = geographicCorners.map(corner => corner[0]);
        const latitudes = geographicCorners.map(corner => corner[1]);
        if (![...longitudes, ...latitudes].every(Number.isFinite) ||
            Math.min(...latitudes) < -90 || Math.max(...latitudes) > 90) {
            throw new Error('Không thể chuyển phạm vi raster sang WGS 84.');
        }
        const bounds = [
            [Math.min(...latitudes), Math.min(...longitudes)],
            [Math.max(...latitudes), Math.max(...longitudes)]
        ];
        const blob = await new Promise((resolve, reject) => {
            canvas.toBlob(result => result
                ? resolve(result)
                : reject(new Error(`Không dựng được ảnh chênh lệch ${indexName}.`)), 'image/png');
        });
        outputUrl = URL.createObjectURL(blob);
        const mean = sum / validPixels;
        const config = {
            id: ++environmentalOverlayId,
            name: `Δ${indexName} · ${firstDate} → ${secondDate}`,
            category: 'ecosystem',
            type: 'raster',
            source: 'local-spectral-index-change',
            sourceUrl: `${firstFile.name} → ${secondFile.name}`,
            date: secondDate,
            opacity: 85,
            visible: true,
            errors: 0,
            featureCount: validPixels,
            featureLabel: 'pixel hợp lệ',
            temporalEnabled: false,
            blendMode: 'normal',
            verticalDatum: 'Không áp dụng',
            objectUrl: outputUrl,
            displayBlob: blob,
            layer: null,
            crs: firstCrs,
            analysisRaster: {
                index: `Δ${indexName}`,
                values: analysisValues,
                width,
                height,
                sourceWidth,
                sourceHeight,
                origin: firstGrid.origin,
                resolution: firstGrid.resolution,
                pixelIsPoint: firstGrid.pixelIsPoint
            },
            statistics: {
                mean,
                minimum,
                maximum,
                acceptedRange: [-validIndexRange, validIndexRange],
                decreasePercent: decreaseCount / validPixels * 100,
                increasePercent: increaseCount / validPixels * 100,
                decreaseThreshold: threshold,
                aoiLimited: Boolean(aoiGeometry),
                pixelsInAoi: aoiGeometry ? pixelsInAoi : null,
                firstDate,
                secondDate
            },
            analysisMetadata: {
                index: indexName,
                formula: `Δ${indexName} = ${indexName}(second) - ${indexName}(first)`,
                acceptedInputValueRange: [-validIndexRange, validIndexRange],
                bandRoles: Object.fromEntries(indexDefinition.roles.map((role, rolePosition) =>
                    [role, {
                        band: bandIndices[rolePosition] + 1,
                        scale: bandScales[rolePosition],
                        offset: bandOffsets[rolePosition]
                    }])),
                method: `Δ${indexName} = ${indexName}(second) - ${indexName}(first); same pixel index in matching grids; pixel-center AOI mask when enabled. Index formula: ${indexDefinition.formula}.`,
                sourceName: `${firstFile.name} → ${secondFile.name}`,
                createdAt: new Date().toISOString(),
                firstDate,
                secondDate,
                bandIndices: bandIndices.map(band => band + 1),
                decreaseThreshold: threshold,
                sourceWidth,
                sourceHeight,
                outputWidth: width,
                outputHeight: height,
                downsampleScaleX: sourceWidth / width,
                downsampleScaleY: sourceHeight / height,
                crs: firstCrs,
                aoiLimited: Boolean(aoiGeometry),
                limitations: 'Requires matching dimensions, CRS, origin, resolution and pixel convention. Downsampled to at most 1,200 pixels per side. No resampling, cloud masking, sensor normalization, date verification or field validation.'
            }
        };
        configureEnvironmentalPane(config);
        config.layer = L.imageOverlay(outputUrl, bounds, {
            opacity: config.opacity / 100,
            pane: config.paneName,
            interactive: false
        });
        config.bounds = L.latLngBounds(bounds);
        registerEnvironmentalLayer(config);
        map.fitBounds(bounds, { maxZoom: 13, padding: [24, 24] });
        status.textContent = `Δ${indexName} (${secondDate} − ${firstDate}) · ${validPixels.toLocaleString('vi-VN')} pixel hợp lệ${aoiGeometry ? ` trong AOI (${pixelsInAoi.toLocaleString('vi-VN')} pixel được xét)` : ''} · trung bình ${mean.toFixed(3)} · min/max ${minimum.toFixed(2)} / ${maximum.toFixed(2)} · ${(decreaseCount / validPixels * 100).toFixed(1)}% giảm hơn ${threshold.toFixed(2)}; ${(increaseCount / validPixels * 100).toFixed(1)}% tăng hơn ngưỡng. Đây là sàng lọc, không xác định nguyên nhân.`;
        setEnvironmentalStatus(`Đã tính chênh lệch ${indexName} cục bộ giữa ${firstDate} và ${secondDate}. Mọi thay đổi cần xác minh ảnh hưởng của mùa vụ, mây, hiệu chỉnh cảm biến và đăng ký ảnh.`);
        outputUrl = '';
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        status.textContent = `Không thể so sánh chỉ số phổ: ${reason}`;
        status.classList.add('is-error');
    } finally {
        if (outputUrl) URL.revokeObjectURL(outputUrl);
        runButton.disabled = false;
    }
};

function makeEnvironmentalGeoJsonLayer(data, category, linkProperty, paneName) {
    const color = environmentalColors[category] || environmentalColors.other;
    return L.geoJSON(data, {
        pane: paneName,
        style: feature => {
            const fill = feature?.properties?._fill;
            return fill
                ? { color: fill, weight: 0.3, opacity: 0.8, fillColor: fill, fillOpacity: 0.72 }
                : { color, weight: 2, opacity: 0.9, fillColor: color, fillOpacity: 0.35 };
        },
        pointToLayer: (feature, latlng) => L.circleMarker(latlng, {
            radius: category === 'tide' ? 8 : 5,
            color,
            weight: 1.5,
            opacity: 0.95,
            fillColor: color,
            fillOpacity: 0.78,
            pane: paneName
        }),
        onEachFeature: (feature, featureLayer) => {
            const properties = feature.properties || {};
            const popup = document.createElement('div');
            Object.entries(properties).forEach(([key, value]) => {
                if (key === linkProperty || key.startsWith('_') || value === null || value === undefined || value === '') return;
                const row = document.createElement('div');
                const label = document.createElement('strong');
                label.textContent = `${key}: `;
                row.append(label, document.createTextNode(String(value).slice(0, 220)));
                popup.appendChild(row);
            });
            const identifier = linkProperty ? properties[linkProperty] : null;
            if (identifier) {
                const link = document.createElement('a');
                link.href = category === 'tide'
                    ? `https://www.ioc-sealevelmonitoring.org/station.php?code=${encodeURIComponent(identifier)}`
                    : `https://www.gbif.org/occurrence/${encodeURIComponent(identifier)}`;
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                link.textContent = category === 'tide' ? 'Mở hồ sơ trạm IOC' : 'Mở hồ sơ ghi nhận GBIF';
                popup.appendChild(link);
            }
            if (popup.childElementCount) featureLayer.bindPopup(popup);
        }
    });
}

function removeEnvironmentalSourceLayers(source) {
    if (environmentalCompareState && environmentalOverlays.some(config =>
        config.source === source &&
        (config.id === environmentalCompareState.leftId || config.id === environmentalCompareState.rightId))) {
        window.clearEnvironmentalCompare(false);
    }
    for (let index = environmentalOverlays.length - 1; index >= 0; index -= 1) {
        const config = environmentalOverlays[index];
        if (config.source !== source) continue;
        disposeEnvironmentalLayer(config);
        environmentalOverlays.splice(index, 1);
    }
    reorderEnvironmentalPanes();
}

window.loadIocTideStations = async function() {
    const button = document.querySelector('.environment-api-btn[onclick="loadIocTideStations()"]');
    if (button) button.disabled = true;
    setEnvironmentalStatus('Đang tải danh mục trạm mực nước IOC theo vùng quan sát…');
    try {
        const { south, west, north, east } = getEnvironmentalRegion();
        const bbox = `${west},${south},${east},${north}`;
        const url = `https://www.ioc-sealevelmonitoring.org/gml.php?showkml=t&show=all&bbox=${encodeURIComponent(bbox)}`;
        const response = await fetch(url, {
            headers: { Accept: 'application/vnd.google-earth.kml+xml, application/xml, text/xml' }
        });
        if (!response.ok) throw new Error(`IOC trả về HTTP ${response.status}.`);
        const xmlText = await response.text();
        const xml = new DOMParser().parseFromString(xmlText, 'application/xml');
        if (xml.getElementsByTagName('parsererror').length) throw new Error('Phản hồi của IOC không phải KML/XML hợp lệ.');

        const features = [];
        Array.from(xml.getElementsByTagNameNS('*', 'Placemark')).forEach(placemark => {
            const name = placemark.getElementsByTagNameNS('*', 'name')[0]?.textContent?.trim() || 'Trạm mực nước';
            const code = placemark.getAttribute('id') || '';
            const description = placemark.getElementsByTagNameNS('*', 'description')[0]?.textContent || '';
            const plainDescription = new DOMParser().parseFromString(description, 'text/html').body.textContent || '';
            const country = plainDescription.match(/Country:\s*([^\r\n]+)/i)?.[1]?.trim() || '';
            if (!/viet\s?nam|vietnam/i.test(country)) return;

            const coordinatesText = placemark.getElementsByTagNameNS('*', 'coordinates')[0]?.textContent?.trim();
            if (!coordinatesText) return;
            const [longitude, latitude] = coordinatesText.split(/[,\s]+/).map(Number);
            if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
            features.push({
                type: 'Feature',
                geometry: { type: 'Point', coordinates: [longitude, latitude] },
                properties: {
                    'Trạm': name,
                    'Mã IOC': code,
                    'Quốc gia': country,
                    'Loại dữ liệu': 'Vị trí trạm; chuỗi và mốc cao độ tùy hồ sơ trạm',
                    stationCode: code
                }
            });
        });

        removeEnvironmentalSourceLayers('ioc');
        if (features.length === 0) {
            renderEnvironmentalOverlays();
            setEnvironmentalStatus('IOC không trả về trạm Việt Nam trong vùng này. Hãy mở rộng vùng quan sát hoặc tải GeoJSON trạm do đơn vị quản lý cung cấp.');
            return;
        }
        const config = {
            id: ++environmentalOverlayId,
            name: 'IOC · Trạm mực nước biển Việt Nam',
            category: 'tide',
            type: 'geojson',
            source: 'ioc',
            sourceUrl: 'https://www.ioc-sealevelmonitoring.org/',
            date: '',
            opacity: 90,
            visible: true,
            errors: 0,
            featureCount: features.length,
            temporalEnabled: false,
            blendMode: 'normal',
            verticalDatum: 'Mốc cao độ tùy metadata từng trạm',
            layer: null,
            crs: 'EPSG:4326'
        };
        configureEnvironmentalPane(config);
        config.sourceData = { type: 'FeatureCollection', features };
        config.layer = makeEnvironmentalGeoJsonLayer(config.sourceData, 'tide', 'stationCode', config.paneName);
        config.bounds = config.layer.getBounds();
        registerEnvironmentalLayer(config);
        setEnvironmentalStatus(`Đã tải ${features.length} vị trí trạm IOC trong vùng quan sát. Đây là lớp vị trí; mở hồ sơ từng trạm để xem tình trạng và chuỗi số liệu.`);
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        setEnvironmentalStatus(`Không tải được trạm IOC: ${reason} Kiểm tra kết nối/CORS hoặc dùng chức năng GeoJSON cục bộ.`, true);
    } finally {
        if (button) button.disabled = false;
    }
};

window.loadGbifObservations = async function() {
    const button = document.querySelector('.environment-api-btn[onclick="loadGbifObservations()"]');
    if (button) button.disabled = true;
    setEnvironmentalStatus('Đang truy vấn ghi nhận loài có tọa độ từ GBIF trong vùng và giai đoạn đã chọn…');
    try {
        const { south, west, north, east } = getEnvironmentalRegion();
        const [startYear, endYear] = getEnvironmentalPhaseRange();
        const polygon = `POLYGON((${west} ${south},${east} ${south},${east} ${north},${west} ${north},${west} ${south}))`;
        const params = new URLSearchParams({
            country: 'VN',
            hasCoordinate: 'true',
            geometry: polygon,
            year: `${startYear},${endYear}`,
            limit: '100'
        });
        const response = await fetch(`https://api.gbif.org/v1/occurrence/search?${params}`);
        if (!response.ok) throw new Error(`GBIF trả về HTTP ${response.status}.`);
        const result = await response.json();
        if (!Array.isArray(result.results)) throw new Error('Phản hồi GBIF không có danh sách ghi nhận hợp lệ.');

        const seen = new Set();
        const features = result.results.flatMap(record => {
            const latitude = Number(record.decimalLatitude);
            const longitude = Number(record.decimalLongitude);
            const id = String(record.gbifID || '');
            if (!id || seen.has(id) || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return [];
            if (latitude < south || latitude > north || longitude < west || longitude > east) return [];
            seen.add(id);
            return [{
                type: 'Feature',
                geometry: { type: 'Point', coordinates: [longitude, latitude] },
                properties: {
                    'Tên khoa học': record.scientificName || record.taxonKey || 'Chưa định danh',
                    'Tên thường gọi': record.vernacularName || '',
                    'Ngày ghi nhận': record.eventDate || '',
                    'Cơ sở ghi nhận': record.basisOfRecord || '',
                    'Bộ dữ liệu': record.datasetName || '',
                    gbifID: id
                }
            }];
        });

        removeEnvironmentalSourceLayers('gbif');
        if (features.length === 0) {
            renderEnvironmentalOverlays();
            setEnvironmentalStatus(`GBIF không có ghi nhận có tọa độ phù hợp trong vùng và giai đoạn ${startYear}–${endYear}.`, true);
            return;
        }
        const config = {
            id: ++environmentalOverlayId,
            name: `GBIF · Ghi nhận loài ${startYear}–${endYear}`,
            category: 'ecosystem',
            type: 'geojson',
            source: 'gbif',
            sourceUrl: 'https://www.gbif.org/',
            date: '',
            period: `${startYear}–${endYear}`,
            opacity: 85,
            visible: true,
            errors: 0,
            featureCount: features.length,
            temporalEnabled: false,
            blendMode: 'normal',
            verticalDatum: 'Không áp dụng',
            layer: null,
            crs: 'EPSG:4326'
        };
        config.sourceData = { type: 'FeatureCollection', features };
        configureEnvironmentalPane(config);
        config.layer = makeEnvironmentalGeoJsonLayer(config.sourceData, 'ecosystem', 'gbifID', config.paneName);
        config.bounds = config.layer.getBounds();
        registerEnvironmentalLayer(config);
        setEnvironmentalStatus(`Đã tải ${features.length} ghi nhận GBIF trong ${startYear}–${endYear}. Số điểm hiển thị bị giới hạn ở 100 và không đại diện mật độ hay độ phong phú thực tế.`);
    } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        setEnvironmentalStatus(`Không tải được ghi nhận GBIF: ${reason} Kiểm tra kết nối/CORS hoặc thu hẹp vùng và thời gian.`, true);
    } finally {
        if (button) button.disabled = false;
    }
};

function setEnvironmentalStatus(message, isError = false) {
    const status = document.getElementById('environment-status');
    if (!status) return;
    status.textContent = message;
    status.classList.toggle('is-error', isError);
}

function escapeEnvironmentalHtml(value) {
    return value.replace(/[&<>"']/g, character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[character]);
}

function renderEnvironmentalOverlays() {
    const list = document.getElementById('environment-layer-list');
    if (!list) return;
    list.replaceChildren();

    if (environmentalOverlays.length === 0) {
        const emptyMessage = document.createElement('p');
        emptyMessage.className = 'environment-empty';
        emptyMessage.textContent = 'Các lớp đã thêm sẽ xuất hiện tại đây.';
        list.appendChild(emptyMessage);
        updateEnvironmentalCompareOptions();
        updateEnvironmentalPerformanceWarning();
        updateWorkspaceLayerMetrics();
        updateEnvironmentalInsights();
        updateAoiPointSourceOptions();
        updateAoiPolygonSourceOptions();
        renderAnalysisReadiness();
        updateMapStatus();
        if (typeof refreshMonitoringSuite === 'function') refreshMonitoringSuite();
        return;
    }

    const groups = new Map();
    environmentalOverlays.forEach(config => {
        let group = groups.get(config.category);
        if (!group) {
            group = document.createElement('details');
            group.className = 'environment-layer-group';
            group.open = true;
            const summary = document.createElement('summary');
            const groupName = document.createElement('span');
            groupName.textContent = environmentalCategoryNames[config.category] || config.category;
            const groupCount = document.createElement('span');
            groupCount.className = 'environment-layer-group-count';
            groupCount.dataset.category = config.category;
            summary.append(groupName, groupCount);
            const toggle = document.createElement('button');
            toggle.type = 'button';
            toggle.className = 'environment-group-toggle';
            toggle.textContent = config.category === 'basemap' ? 'Nền đang chọn ở bản đồ' : 'Bật/tắt nhóm';
            toggle.disabled = config.category === 'basemap';
            toggle.setAttribute('aria-label', `Bật hoặc tắt nhóm ${groupName.textContent}`);
            toggle.addEventListener('click', event => {
                event.preventDefault();
                if (config.category === 'basemap') return;
                if (environmentalCompareState) window.clearEnvironmentalCompare(false);
                const categoryConfigs = environmentalOverlays.filter(layer => layer.category === config.category);
                const shouldEnable = categoryConfigs.some(layer => !layer.visible);
                categoryConfigs.forEach(layer => {
                    layer.visible = shouldEnable;
                    if (shouldEnable) layer.layer.addTo(map);
                    else map.removeLayer(layer.layer);
                });
                renderEnvironmentalOverlays();
            });
            group.append(summary, toggle);
            groups.set(config.category, group);
            list.appendChild(group);
        }
        const item = document.createElement('div');
        item.className = 'environment-layer-item';
        item.dataset.layerId = String(config.id);
        item.style.setProperty('--environment-layer-color', environmentalColors[config.category] || environmentalColors.other);
        const heading = document.createElement('div');
        heading.className = 'environment-layer-heading';
        heading.draggable = config.role !== 'basemap';

        const visibility = document.createElement('input');
        visibility.type = 'checkbox';
        visibility.checked = config.visible;
        visibility.setAttribute('aria-label', `Hiển thị lớp ${config.name}`);
        visibility.addEventListener('change', () => {
            if (config.role === 'basemap') {
                if (visibility.checked) window.LayerManager.toggle(config.id, true);
                else visibility.checked = true;
                return;
            }
            if (environmentalCompareState) window.clearEnvironmentalCompare(false);
            config.visible = visibility.checked;
            if (config.visible && typeof enforceExclusiveRaster === 'function') enforceExclusiveRaster(config);
            if (config.visible) config.layer.addTo(map);
            else map.removeLayer(config.layer);
            renderEnvironmentalOverlays();
        });

        const label = document.createElement('span');
        label.className = 'environment-layer-name';
        label.textContent = config.name;
        const actions = document.createElement('div');
        actions.className = 'environment-layer-actions';
        const moveUp = document.createElement('button');
        moveUp.type = 'button';
        moveUp.className = 'environment-order-btn';
        moveUp.textContent = '↑';
        moveUp.title = 'Đưa lớp lên trên';
        moveUp.setAttribute('aria-label', `Đưa lớp ${config.name} lên trên`);
        moveUp.disabled = config.role === 'basemap' ||
            environmentalOverlays.indexOf(config) === environmentalOverlays.length - 1;
        moveUp.addEventListener('click', () => window.LayerManager.move(config.id, 1));
        const moveDown = document.createElement('button');
        moveDown.type = 'button';
        moveDown.className = 'environment-order-btn';
        moveDown.textContent = '↓';
        moveDown.title = 'Đưa lớp xuống dưới';
        moveDown.setAttribute('aria-label', `Đưa lớp ${config.name} xuống dưới`);
        moveDown.disabled = config.role === 'basemap' || environmentalOverlays.indexOf(config) === 0;
        moveDown.addEventListener('click', () => window.LayerManager.move(config.id, -1));
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'environment-remove-btn';
        remove.textContent = 'Xóa';
        remove.setAttribute('aria-label', `Xóa lớp ${config.name}`);
        remove.disabled = config.role === 'basemap';
        remove.addEventListener('click', () => {
            window.LayerManager.remove(config.id);
            setEnvironmentalStatus(`Đã xóa lớp “${config.name}”.`);
        });
        actions.append(moveUp, moveDown, remove);
        const more = document.createElement('details');
        more.className = 'environment-layer-more';
        const moreSummary = document.createElement('summary');
        moreSummary.textContent = 'Tác vụ';
        const moreActions = document.createElement('div');
        moreActions.className = 'environment-layer-more-actions';
        const addAction = (text, action, disabled = false) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = text;
            button.disabled = disabled;
            button.addEventListener('click', action);
            moreActions.appendChild(button);
        };
        addAction('Đổi tên', () => {
            const name = window.prompt('Tên lớp mới:', config.name);
            if (name !== null) window.LayerManager.rename(config.id, name);
        }, config.role === 'basemap');
        addAction('Phóng tới', () => {
            if (!window.LayerManager.zoomTo(config.id)) {
                setEnvironmentalStatus(`Lớp “${config.name}” không khai báo extent để phóng tới.`);
            }
        }, !config.bounds);
        addAction('Cô lập lớp', () => window.LayerManager.isolate(config.id));
        addAction('Nhân đôi', () => {
            if (!window.LayerManager.duplicate(config.id)) {
                setEnvironmentalStatus('Lớp này không hỗ trợ nhân đôi bằng dữ liệu hiện có.', true);
            }
        }, !(config.type === 'wms' || config.type === 'xyz' || config.sourceData));
        if (config.analysisMetadata && config.statistics) {
            addAction('Xuất báo cáo phân tích JSON', () => window.exportRasterAnalysisReport(config.id));
            addAction('Xuất PNG hiển thị (không tọa độ)', () => window.exportRasterDisplayPng(config.id));
        }
        more.append(moreSummary, moreActions);
        actions.appendChild(more);
        heading.append(visibility, label, actions);
        item.appendChild(heading);

        const metadata = document.createElement('div');
        metadata.className = 'environment-layer-meta';
        const timeDescription = config.period || config.date || (config.type === 'geojson' ? 'GeoJSON' : config.temporalEnabled === false ? 'Lớp hiện hành' : 'Không khai báo thời gian');
        metadata.textContent = `${environmentalCategoryNames[config.category] || config.category} · ${config.type.toUpperCase()} · ${timeDescription}`;
        item.appendChild(metadata);
        if (typeof appendLayerCoverageBadge === 'function') appendLayerCoverageBadge(item, config);
        if (config.featureCount !== undefined) {
            const count = document.createElement('div');
            count.className = 'environment-layer-meta';
            count.textContent = `${config.featureCount.toLocaleString('vi-VN')} ${config.featureLabel || 'đối tượng'}`;
            item.appendChild(count);
        }
        if (config.verticalDatum && config.verticalDatum !== 'Không áp dụng' && config.verticalDatum !== 'Chưa khai báo') {
            const datum = document.createElement('div');
            datum.className = 'environment-layer-meta environment-layer-datum';
            datum.textContent = `Cao độ / mực nước: ${config.verticalDatum}`;
            item.appendChild(datum);
        }
        const metadataDetails = document.createElement('details');
        metadataDetails.className = 'environment-layer-metadata';
        const metadataSummary = document.createElement('summary');
        metadataSummary.textContent = 'Metadata';
        const metadataBody = document.createElement('div');
        const metadataRecord = window.LayerManager.getMetadata(config.id);
        [
            ['Vai trò', metadataRecord.role],
            ['Nguồn', metadataRecord.source],
            ['CRS', metadataRecord.crs],
            ['Datum', metadataRecord.verticalDatum],
            ['Thời gian', metadataRecord.date],
            ['Phương pháp', config.analysisMetadata?.method || (config.statistics
                ? 'Chỉ số phổ tính cục bộ từ các băng được chọn'
                : config.sourceData ? 'Vector hiển thị từ GeoJSON' : 'Hiển thị lớp dịch vụ; không xử lý pixel')],
            ...(config.analysisMetadata ? [
                ['Đầu vào', config.analysisMetadata.sourceName],
                ...(config.analysisMetadata.formula ? [['Công thức', config.analysisMetadata.formula]] : []),
                ...(config.analysisMetadata.bandRoles ? [[
                    'Vai trò / băng / scale / offset',
                    Object.entries(config.analysisMetadata.bandRoles)
                        .map(([role, details]) => `${role}: ${details.band} / ${details.scale} / ${details.offset}`)
                        .join(' · ')
                ]] : []),
                ...(config.analysisMetadata.firstDate ? [['Ngày gốc', config.analysisMetadata.firstDate]] : []),
                ...(config.analysisMetadata.secondDate ? [['Ngày so sánh', config.analysisMetadata.secondDate]] : []),
                ...(config.analysisMetadata.redBand ? [['Băng đỏ', config.analysisMetadata.redBand]] : []),
                ...(config.analysisMetadata.nirBand ? [['Băng NIR', config.analysisMetadata.nirBand]] : []),
                ...(config.analysisMetadata.outputWidth ? [['Lưới đầu ra', `${config.analysisMetadata.outputWidth} × ${config.analysisMetadata.outputHeight} pixel`]] : []),
                ...(config.analysisMetadata.matchedPointCount !== undefined ? [
                    ['Kết quả vector', `${config.analysisMetadata.matchedPointCount} điểm · ${config.analysisMetadata.matchedLineFeatureCount || 0} đường · ${((config.analysisMetadata.matchedLineLengthMeters || 0) / 1000).toFixed(3)} km`],
                    ['Trường số tổng hợp', `${config.analysisMetadata.numericAttributeSummary?.fieldCount || 0} (mỗi feature kết quả có trọng số như nhau)`]
                ] : []),
                ...(config.statistics ? [['Thống kê pixel', `mean ${config.statistics.mean.toFixed(3)} · min/max ${config.statistics.minimum.toFixed(3)} / ${config.statistics.maximum.toFixed(3)}`]] : []),
                ['Thời điểm xử lý', config.analysisMetadata.createdAt],
                ['Giới hạn', config.analysisMetadata.limitations]
            ] : [])
        ].forEach(([key, value]) => {
            const row = document.createElement('div');
            row.textContent = `${key}: ${value}`;
            metadataBody.appendChild(row);
        });
        metadataDetails.append(metadataSummary, metadataBody);
        item.appendChild(metadataDetails);

        const opacityRow = document.createElement('label');
        opacityRow.className = 'environment-opacity-row';
        const opacityLabel = document.createElement('span');
        opacityLabel.textContent = 'Độ phủ hiển thị';
        const opacityValue = document.createElement('output');
        opacityValue.textContent = `${config.opacity}%`;
        const opacity = document.createElement('input');
        opacity.type = 'range';
        opacity.min = '0';
        opacity.max = '100';
        opacity.value = String(config.opacity);
        opacity.setAttribute('aria-label', `Độ mờ lớp ${config.name}`);
        opacity.addEventListener('input', () => {
            config.opacity = Number(opacity.value);
            opacityValue.textContent = `${config.opacity}%`;
            if (config.type === 'geojson') {
                config.layer.setStyle({ opacity: config.opacity / 100, fillOpacity: config.opacity / 100 * 0.55 });
            } else {
                config.layer.setOpacity(config.opacity / 100);
            }
            updateEnvironmentalInsights();
        });
        opacityRow.append(opacityLabel, opacity, opacityValue);
        item.appendChild(opacityRow);

        const blendRow = document.createElement('label');
        blendRow.className = 'environment-blend-row';
        const blendLabel = document.createElement('span');
        blendLabel.textContent = 'Phối trộn';
        const blendMode = document.createElement('select');
        blendMode.className = 'input-field environment-blend-select';
        blendMode.setAttribute('aria-label', `Chế độ phối trộn lớp ${config.name}`);
        [
            ['normal', 'Bình thường'],
            ['multiply', 'Nhân (Multiply)'],
            ['screen', 'Làm sáng (Screen)'],
            ['overlay', 'Tương phản (Overlay)'],
            ['difference', 'Khác biệt (Difference)']
        ].forEach(([value, labelText]) => {
            const option = document.createElement('option');
            option.value = value;
            option.textContent = labelText;
            blendMode.appendChild(option);
        });
        blendMode.value = config.blendMode || 'normal';
        blendMode.addEventListener('change', () => {
            config.blendMode = blendMode.value;
            const pane = map.getPane(config.paneName);
            if (pane) pane.style.mixBlendMode = environmentalBlendModes[config.blendMode] || 'normal';
        });
        blendRow.append(blendLabel, blendMode);
        if (config.role !== 'basemap') item.appendChild(blendRow);

        if (config.type === 'wms' || config.type === 'xyz') {
            const dateRow = document.createElement('label');
            dateRow.className = 'environment-date-row';
            const dateLabel = document.createElement('span');
            dateLabel.textContent = 'Ngày dữ liệu';
            const dateInput = document.createElement('input');
            dateInput.type = 'date';
            dateInput.value = config.date;
            dateInput.disabled = !config.temporalEnabled;
            dateInput.addEventListener('change', () => {
                if (!dateInput.value) return;
                updateEnvironmentalLayerDate(config, dateInput.value);
                renderEnvironmentalOverlays();
                setEnvironmentalStatus(`Đã cập nhật “${config.name}” sang ngày ${config.date}.`);
            });
            dateRow.append(dateLabel, dateInput);
            item.appendChild(dateRow);

            if (config.temporalEnabled) {
                const yearRow = document.createElement('label');
                yearRow.className = 'environment-layer-year-row';
                const yearLabel = document.createElement('span');
                yearLabel.textContent = 'Năm';
                const yearSlider = document.createElement('input');
                yearSlider.type = 'range';
                const [yearMin, yearMax] = typeof layerYearBounds === 'function'
                    ? layerYearBounds(config)
                    : [config.minYear || 2000, new Date().getFullYear()];
                yearSlider.min = String(yearMin);
                yearSlider.max = String(yearMax);
                yearSlider.value = String(Number(config.date.slice(0, 4)) || new Date().getFullYear());
                yearSlider.setAttribute('aria-label', `Năm dữ liệu lớp ${config.name}`);
                const yearValue = document.createElement('output');
                yearValue.textContent = yearSlider.value;
                yearSlider.addEventListener('input', () => {
                    const year = Number(yearSlider.value);
                    const [, month = '01', day = '01'] = config.date.split('-');
                    const lastDay = new Date(Date.UTC(year, Number(month), 0)).getUTCDate();
                    const nextDate = `${year}-${month}-${String(Math.min(Number(day), lastDay)).padStart(2, '0')}`;
                    yearValue.textContent = String(year);
                    dateInput.value = nextDate;
                });
                yearSlider.addEventListener('change', () => {
                    const year = Number(yearSlider.value);
                    const [, month = '01', day = '01'] = config.date.split('-');
                    const lastDay = new Date(Date.UTC(year, Number(month), 0)).getUTCDate();
                    const nextDate = `${year}-${month}-${String(Math.min(Number(day), lastDay)).padStart(2, '0')}`;
                    updateEnvironmentalLayerDate(config, nextDate);
                    const yearMetadata = item.querySelector('.environment-layer-meta');
                    if (yearMetadata) yearMetadata.textContent = `${environmentalCategoryNames[config.category] || config.category} · ${config.type.toUpperCase()} · ${nextDate}`;
                    updateEnvironmentalInsights();
                    updateMapStatus();
                });
                yearRow.append(yearLabel, yearSlider, yearValue);
                item.appendChild(yearRow);
            } else {
                const timeNote = document.createElement('div');
                timeNote.className = 'environment-layer-meta environment-time-note';
                timeNote.textContent = 'Máy chủ không khai báo mẫu thời gian; ngày không thể điều khiển lớp này.';
                item.appendChild(timeNote);
            }
        }

        if (config.errors) {
            const error = document.createElement('p');
            error.className = 'environment-layer-error';
            error.textContent = `${config.errors} ô bản đồ bị lỗi tải`;
            item.appendChild(error);
        }
        const selectedFilter = document.getElementById('environment-layer-filter')?.value || 'all';
        const searchTerm = (document.getElementById('environment-layer-search')?.value || '').trim().toLocaleLowerCase();
        const layerText = `${config.name} ${config.type} ${config.category} ${config.source || ''} ${config.sourceUrl || ''}`.toLocaleLowerCase();
        item.hidden = (selectedFilter !== 'all' && selectedFilter !== config.category) ||
            (searchTerm.length > 0 && !layerText.includes(searchTerm));
        heading.addEventListener('dragstart', event => {
            event.dataTransfer.setData('text/plain', String(config.id));
            event.dataTransfer.effectAllowed = 'move';
        });
        item.addEventListener('dragover', event => {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
        });
        item.addEventListener('drop', event => {
            event.preventDefault();
            const draggedId = Number(event.dataTransfer.getData('text/plain'));
            const dragged = environmentalOverlays.find(layer => layer.id === draggedId);
            if (dragged && dragged !== config) moveEnvironmentalLayerTo(dragged, environmentalOverlays.indexOf(config));
        });
        group.appendChild(item);
    });
    groups.forEach(group => {
        const count = group.querySelector('.environment-layer-group-count');
        const items = [...group.querySelectorAll('.environment-layer-item')];
        const visibleCount = items.filter(item => item.querySelector('input[type="checkbox"]')?.checked).length;
        if (count) count.textContent = `${items.length} · ${visibleCount} bật`;
        group.hidden = items.every(item => item.hidden);
    });
    updateEnvironmentalCompareOptions();
    updateEnvironmentalPerformanceWarning();
    updateWorkspaceLayerMetrics();
    updateEnvironmentalInsights();
    updateAoiPointSourceOptions();
    updateAoiPolygonSourceOptions();
    renderAnalysisReadiness();
    updateMapStatus();
    if (typeof refreshMonitoringSuite === 'function') refreshMonitoringSuite();
}

function updateEnvironmentalInsights() {
    const panel = document.getElementById('environment-analysis');
    if (!panel) return;
    panel.replaceChildren();
    const title = document.createElement('strong');
    title.textContent = 'Nhận định & hướng kiểm tra';
    panel.appendChild(title);

    const visible = environmentalOverlays.filter(config => config.visible && config.role !== 'basemap');
    const statements = [];
    const datedLayers = visible.filter(config => config.date && config.temporalEnabled);
    if (visible.length === 0) {
        statements.push('Bật hoặc nạp ít nhất một lớp dữ liệu để bắt đầu đối chiếu.');
    } else {
        const categories = new Set(visible.map(config => config.category));
        statements.push(`${visible.length} lớp đang hiển thị thuộc ${categories.size} nhóm dữ liệu. Các chế độ phối trộn giúp làm lộ vùng trùng phủ; màu kết quả phụ thuộc kiểu dữ liệu và không phải phép tính chỉ số ảnh.`);
    }

    const dateYears = datedLayers.map(config => Number(config.date.slice(0, 4))).filter(Number.isFinite);
    if (dateYears.length > 1) {
        const firstYear = Math.min(...dateYears);
        const lastYear = Math.max(...dateYears);
        if (firstYear !== lastYear) {
            statements.push(`Các lớp thời gian trải từ ${firstYear} đến ${lastYear}. So sánh cùng mùa/tháng và độ phân giải trước khi diễn giải biến động.`);
        } else {
            statements.push(`Các lớp thời gian hiện cùng năm ${firstYear}; hãy kiểm tra tháng/ngày, độ phủ mây và chất lượng ảnh trước khi kết luận.`);
        }
    } else if (datedLayers.length === 1) {
        statements.push(`Lớp có thời gian đang chọn: ${datedLayers[0].date}. Thêm cùng nguồn ở năm khác để tạo đối chiếu thời gian.`);
    }

    const tideLayers = visible.filter(config => config.category === 'tide');
    if (tideLayers.length) {
        const stationCount = tideLayers.reduce((sum, config) => sum + (config.featureCount || 0), 0);
        statements.push(`${stationCount} vị trí trạm triều đang hiển thị; đối chiếu hồ sơ IOC và kiểm tra mốc gốc, chuỗi đo, khoảng trống dữ liệu tại từng trạm.`);
    }
    const hazardLayers = visible.filter(config => config.category === 'hazard');
    if (hazardLayers.some(config => /ngập/i.test(config.name))) {
        statements.push('Lớp bản đồ ngập vệ tinh là dấu hiệu bề mặt nước theo thời điểm; cần đối chiếu ảnh trước/sau, mây, thủy triều và dữ liệu mưa/hiện trường để khoanh vùng đáng tin cậy.');
    }
    if (hazardLayers.some(config => /nhiệt/i.test(config.name))) {
        statements.push('Lớp dị thường nhiệt đánh dấu tín hiệu nhiệt vệ tinh để sàng lọc điểm cần kiểm tra; không xác nhận đám cháy, diện tích cháy hoặc nguyên nhân. Đối chiếu ảnh nền, ngày quan sát và dữ liệu hiện trường.');
    }
    const spectralLayers = visible.filter(config => config.source === 'local-spectral-index');
    if (spectralLayers.length) {
        statements.push(`Chỉ số phổ cục bộ đang hiển thị: ${spectralLayers.map(config => config.analysisMetadata.index).join(', ')}. Ngưỡng chỉ là tham chiếu theo công thức/băng đã chọn; xác minh cảm biến, scale/offset, hiệu chỉnh khí quyển, mây/bóng mây và mùa vụ trước khi diễn giải.`);
    }
    const indexChangeLayers = visible.filter(config =>
        ['local-ndvi-change', 'local-spectral-index-change'].includes(config.source));
    if (indexChangeLayers.length) {
        statements.push(`Chênh lệch ${indexChangeLayers.map(config => `Δ${config.analysisMetadata.index}`).join(', ')} là tín hiệu giữa hai ảnh, không phải bằng chứng thay đổi lớp phủ hoặc nguyên nhân. Khác mùa, mây, cảm biến, hiệu chỉnh hoặc sai lệch đăng ký ảnh có thể tạo biến động giả.`);
    }
    const biodiversityLayers = visible.filter(config => config.category === 'ecosystem');
    if (biodiversityLayers.length) {
        const recordCount = biodiversityLayers.reduce((sum, config) => sum + (config.featureCount || 0), 0);
        statements.push(`${recordCount} ghi nhận đa dạng sinh học đang hiển thị. Mức độ ghi nhận bị chi phối bởi nỗ lực khảo sát và không đồng nghĩa mật độ loài.`);
    }
    if (visible.some(config => config.category === 'datum' || config.category === 'tide')) {
        statements.push('Không so sánh trực tiếp cao độ/mực nước giữa các lớp nếu chưa xác định và chuyển đổi về cùng vertical datum (ví dụ mốc Hòn Dấu, MSL hoặc EGM2008).');
    }

    statements.forEach(text => {
        const entry = document.createElement('p');
        entry.textContent = text;
        panel.appendChild(entry);
    });
}

function renderAnalysisReadiness() {
    const list = document.getElementById('analysis-readiness-list');
    const aoiStatus = document.getElementById('analysis-readiness-aoi');
    if (!list || !aoiStatus) return;
    updateNdviAoiControl();

    const indexResult = environmentalOverlays.find(config =>
        config.source === 'local-spectral-index' && config.statistics && config.objectUrl);
    const ndviChangeResult = environmentalOverlays.find(config =>
        ['local-ndvi-change', 'local-spectral-index-change'].includes(config.source) &&
        config.statistics && config.objectUrl);
    const localVectorCount = environmentalOverlays.filter(config =>
        config.type === 'geojson' && config.source === 'local-import').length;
    const spatialSourceCount = environmentalOverlays.filter(config =>
        config.type === 'geojson' &&
        config.role !== 'aoi' &&
        config.source !== 'aoi-vector-screen' &&
        config.sourceData &&
        getGeoJsonFeatures(config.sourceData).some(feature =>
            isPointGeometry(feature.geometry) || isLineGeometry(feature.geometry))
    ).length;
    const rawRasterCount = environmentalOverlays.filter(config =>
        config.type === 'raster' && config.sourceData && !config.statistics).length;

    aoiStatus.textContent = activeStudyArea
        ? `AOI · ${(sphericalPolygonArea(activeStudyArea) / 1000000).toFixed(2)} km²`
        : 'AOI chưa chọn';
    list.replaceChildren();

    const capabilities = [
        {
            name: 'Chỉ số phổ từ GeoTIFF',
            state: indexResult ? 'Kết quả có sẵn' : 'Công cụ có sẵn',
            available: true,
            detail: indexResult
                ? `${indexResult.analysisMetadata.index} · ${indexResult.featureCount?.toLocaleString('vi-VN') || '—'} pixel hợp lệ · mean ${indexResult.statistics.mean.toFixed(3)} · ${indexResult.statistics.aoiLimited ? 'thống kê giới hạn theo AOI' : 'tính trên toàn ảnh'}.`
                : 'Cần GeoTIFF đa băng; hỗ trợ NDVI, NDWI, NDMI, NDBI và EVI. Có thể tính toàn ảnh hoặc giới hạn pixel theo AOI đang hoạt động.',
            action: 'ndvi'
        },
        {
            name: 'So sánh biến động chỉ số phổ',
            state: ndviChangeResult ? 'Kết quả có sẵn' : 'Có thể chạy',
            available: true,
            detail: ndviChangeResult
                ? `Δ${ndviChangeResult.analysisMetadata.index} ${ndviChangeResult.statistics.firstDate} → ${ndviChangeResult.statistics.secondDate} · ${ndviChangeResult.featureCount.toLocaleString('vi-VN')} pixel · mean ${ndviChangeResult.statistics.mean.toFixed(3)}. Cần kiểm tra mùa vụ, chất lượng ảnh và đăng ký không gian.`
                : `So sánh hai GeoTIFF cùng kích thước, CRS, origin và độ phân giải; dùng chỉ số/băng đang chọn và nhập ngày quan sát theo thứ tự. ${rawRasterCount} raster dịch vụ thô hiện không được dùng tự động làm đầu vào.`,
            action: 'ndvi-change'
        },
        {
            name: 'Sàng lọc nước / ngập',
            state: 'Chưa khả dụng',
            available: false,
            detail: 'Các lớp dịch vụ ngập/nước hiện chỉ để hiển thị; chưa có raster pixel-accessible và công cụ thống kê/clipping trong AOI.',
            action: ''
        },
        {
            name: 'Địa hình: slope / aspect',
            state: 'Chưa khả dụng',
            available: false,
            detail: 'Chưa có DEM cục bộ và thuật toán địa hình. Không suy ra cao độ từ basemap hoặc ảnh hiển thị.',
            action: ''
        },
        {
            name: 'Phân tích điểm / đường trong AOI',
            state: activeStudyArea && spatialSourceCount ? 'Có thể chạy' : 'Cần AOI và lớp vector tương thích',
            available: true,
            detail: `Có ${spatialSourceCount} lớp GeoJSON chứa Point/MultiPoint/LineString (${localVectorCount} lớp GeoJSON cục bộ). Điểm được chọn theo AOI, đường được cắt và tính chiều dài xấp xỉ; chỉ EPSG:4326, không cắt polygon hoặc tính mật độ/độ đại diện.`,
            action: ''
        }
    ];

    capabilities.forEach(capability => {
        const item = document.createElement('article');
        item.className = `analysis-readiness-item${capability.available ? ' is-available' : ' is-unavailable'}`;
        const heading = document.createElement('div');
        heading.className = 'analysis-readiness-heading';
        const name = document.createElement('strong');
        name.textContent = capability.name;
        const state = document.createElement('span');
        state.textContent = capability.state;
        heading.append(name, state);
        const detail = document.createElement('p');
        detail.textContent = capability.detail;
        item.append(heading, detail);
        if (capability.action) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'environment-small-btn';
            button.textContent = capability.action === 'ndvi-change'
                ? ndviChangeResult ? 'Mở công cụ so sánh' : 'Chọn hai GeoTIFF'
                : indexResult ? 'Mở công cụ chỉ số' : 'Chọn GeoTIFF đa băng';
            button.addEventListener('click', () => {
                const panel = document.querySelector('.environment-raster-analysis');
                const changePanel = document.querySelector('.environment-ndvi-change');
                const input = document.getElementById(capability.action === 'ndvi-change'
                    ? 'environment-ndvi-change-first'
                    : 'environment-ndvi-file');
                if (!panel || !input) return;
                panel.open = true;
                if (capability.action === 'ndvi-change' && changePanel) changePanel.open = true;
                panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
                input.focus({ preventScroll: true });
            });
            item.appendChild(button);
        }
        list.appendChild(item);
    });
}

window.updateMapStatus = function() {
    if (!map) return;
    const center = map.getCenter();
    const centerNode = document.getElementById('map-center-status');
    const basemapNode = document.getElementById('map-basemap-status');
    const zoomNode = document.getElementById('map-zoom-status');
    const layerNode = document.getElementById('map-layer-status');
    const periodNode = document.getElementById('map-period-status');
    const datumNode = document.getElementById('map-datum-status');
    if (!centerNode || !basemapNode || !zoomNode || !layerNode || !periodNode || !datumNode) return;

    centerNode.textContent = `${center.lat.toFixed(4)}, ${center.lng.toFixed(4)}`;
    const basemapName = { street: 'Đường phố', satellite: 'Vệ tinh', terrain: 'Địa hình', light: 'Nền xám' }[currentLayer] || currentLayer;
    const provider = mapLayers[currentLayer]?.providerLabel?.();
    basemapNode.textContent = provider ? `${basemapName} · ${provider}` : basemapName;
    zoomNode.textContent = map.getZoom().toFixed(1);
    const dataLayers = environmentalOverlays.filter(config => config.role !== 'basemap');
    layerNode.textContent = `${dataLayers.filter(config => config.visible).length} / ${dataLayers.length}`;
    const dates = environmentalOverlays
        .filter(config => config.visible && config.role !== 'basemap')
        .map(config => config.period || (config.date ? config.date.slice(0, 4) : ''))
        .filter(Boolean);
    periodNode.textContent = [...new Set(dates)].join(', ') || 'Chưa có lớp thời gian';
    datumNode.textContent = document.getElementById('environment-datum')?.value || 'Chưa khai báo';
    const visibleCount = dataLayers.filter(config => config.visible).length;
    const totalNode = document.getElementById('workspace-layer-count');
    const visibleNode = document.getElementById('workspace-visible-count');
    const regionNode = document.getElementById('workspace-region-name');
    if (totalNode) totalNode.textContent = String(environmentalOverlays.length);
    if (visibleNode) visibleNode.textContent = String(visibleCount);
    if (regionNode) regionNode.textContent = document.querySelector('#environment-region option:checked')?.textContent || '-';
};

/* ===== ENVIRONMENTAL MONITORING SUITE v2 =====
 * Catalog of verified environmental services, live temporal coverage (NASA GIBS DescribeDomains),
 * year-by-year coverage snapping, tide gauges (UHSLC / IOC / model sea level), vertical datum tools,
 * bottom-right status bar, time badge, automatic legend and purpose-based conclusions.
 * Rule: every number shown here comes from a request or from a calculation whose method is printed
 * next to it; anything rule-based is labelled as screening guidance.
 */

const MONITOR_CURRENT_YEAR = new Date().getFullYear();
const GIBS_WMS_3857 = 'https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi';
const GIBS_WMTS_3857 = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/wmts.cgi';
const GIBS_DOCS = 'https://nasa-gibs.github.io/gibs-api-docs/';

const MONITOR_PHASES = [
    { key: 'p1', label: '2000–2009', start: 2000, end: 2009, className: 'phase-1' },
    { key: 'p2', label: '2010–2019', start: 2010, end: 2019, className: 'phase-2' },
    { key: 'p3', label: `2020–${MONITOR_CURRENT_YEAR}`, start: 2020, end: MONITOR_CURRENT_YEAR, className: 'phase-3' }
];

function phaseForYear(year) {
    return MONITOR_PHASES.find(phase => year >= phase.start && year <= phase.end) || null;
}

/* ---------- Category palette (mirrors --cat-* tokens in all-styles.css) ---------- */
Object.assign(environmentalColors, {
    basemap: '#64748b',
    imagery: '#2563a8',
    ecosystem: '#2f8a4e',
    landcover: '#9a7b1c',
    water: '#0b84a5',
    ocean: '#1d4f91',
    hazard: '#c2410c',
    weather: '#7a52c7',
    air: '#8a5a44',
    population: '#b8326f',
    tide: '#0f8b8d',
    datum: '#5b4bb3',
    other: '#64748b'
});
Object.assign(environmentalCategoryNames, {
    landcover: 'Lớp phủ đất',
    water: 'Mặt nước / ngập',
    ocean: 'Biển / đại dương',
    air: 'Không khí',
    population: 'Dân cư / mật độ'
});

/* ---------- Data catalog ----------
 * fallback: coverage used only when the live DescribeDomains request fails (marked as such in the UI).
 * Values below were read from GIBS DescribeDomains / provider pages on 2026-10-13.
 */
const environmentalCatalog = [
    {
        key: 'modis', category: 'imagery', name: 'MODIS Terra · Ảnh màu thực',
        provider: 'NASA GIBS', type: 'wms', url: GIBS_WMS_3857, layer: 'MODIS_Terra_CorrectedReflectance_TrueColor',
        gibsId: 'MODIS_Terra_CorrectedReflectance_TrueColor', step: 'Hằng ngày', resolution: '250 m',
        fallback: [{ start: '2000-02-24', end: null, period: 'P1D' }], opacity: 75, blend: 'normal',
        reads: 'Màu tự nhiên: nhận diện mây, bờ biển, bãi bồi, nước đục, cháy rừng lớn.',
        limits: 'Ảnh từng ngày, thường có mây; không phải lớp phân loại.'
    },
    {
        key: 'viirs', category: 'imagery', name: 'VIIRS SNPP · Ảnh màu thực',
        provider: 'NASA GIBS', type: 'wms', url: GIBS_WMS_3857, layer: 'VIIRS_SNPP_CorrectedReflectance_TrueColor',
        gibsId: 'VIIRS_SNPP_CorrectedReflectance_TrueColor', step: 'Hằng ngày', resolution: '250 m',
        fallback: [{ start: '2015-11-24', end: null, period: 'P1D' }], opacity: 75, blend: 'normal',
        reads: 'Ảnh màu thực từ VIIRS, dùng thay MODIS khi MODIS thiếu ảnh.',
        limits: 'Có mây; khác cảm biến với MODIS nên không so sánh màu trực tiếp.'
    },
    {
        key: 'ndvi-monthly', category: 'ecosystem', name: 'MODIS Terra · NDVI tháng',
        provider: 'NASA GIBS', type: 'wms', url: GIBS_WMS_3857, layer: 'MODIS_Terra_L3_NDVI_Monthly',
        gibsId: 'MODIS_Terra_L3_NDVI_Monthly', step: 'Hằng tháng', resolution: '1 km',
        fallback: [{ start: '2000-03-01', end: '2026-08-01', period: 'P1M' }], opacity: 70, blend: 'multiply',
        reads: 'Độ xanh thảm thực vật theo tháng; hợp để so sánh cùng tháng giữa các năm.',
        limits: '1 km không thấy dải rừng ngập mặn hẹp; mùa vụ và mây ảnh hưởng giá trị.'
    },
    {
        key: 'ndvi', category: 'ecosystem', name: 'MODIS Terra · NDVI 8 ngày',
        provider: 'NASA GIBS', type: 'wms', url: GIBS_WMS_3857, layer: 'MODIS_Terra_NDVI_8Day',
        gibsId: 'MODIS_Terra_NDVI_8Day', step: '8 ngày', resolution: '250 m',
        fallback: [{ start: '2025-02-12', end: null, period: 'P1D' }], opacity: 70, blend: 'multiply',
        reads: 'NDVI chi tiết hơn (250 m) cho giai đoạn gần đây.',
        limits: 'GIBS chỉ cung cấp lớp này từ 2025; dùng NDVI tháng cho chuỗi dài.'
    },
    {
        key: 'landcover', category: 'landcover', name: 'MODIS · Lớp phủ đất IGBP (năm)',
        provider: 'NASA GIBS', type: 'wms', url: GIBS_WMS_3857, layer: 'MODIS_Combined_L3_IGBP_Land_Cover_Type_Annual',
        gibsId: 'MODIS_Combined_L3_IGBP_Land_Cover_Type_Annual', step: 'Hằng năm', resolution: '500 m',
        fallback: [{ start: '2001-01-01', end: '2024-01-01', period: 'P1Y' }], opacity: 70, blend: 'normal',
        reads: 'Phân loại 17 lớp IGBP (rừng, đất ngập nước, đô thị, nông nghiệp…) cho từng năm.',
        limits: '500 m; sai số phân loại cục bộ; so sánh năm cần xét cả thay đổi thuật toán.'
    },
    {
        key: 'flood', category: 'water', name: 'MODIS · Bản đồ ngập 1 ngày',
        provider: 'NASA GIBS', type: 'wms', url: GIBS_WMS_3857, layer: 'MODIS_Combined_Flood_1-Day',
        gibsId: 'MODIS_Combined_Flood_1-Day', step: 'Hằng ngày', resolution: '250 m',
        fallback: [{ start: '2021-01-01', end: null, period: 'P1D' }], opacity: 80, blend: 'screen',
        reads: 'Mặt nước bất thường phát hiện trong một ngày quan sát.',
        limits: 'Bỏ sót dưới mây; dễ nhầm bóng mây/địa hình; không có độ sâu ngập.'
    },
    {
        key: 'jrc-occurrence', category: 'water', name: 'JRC GSW · Tần suất mặt nước 1984–2021',
        provider: 'EC JRC / Google', type: 'xyz', url: 'https://storage.googleapis.com/global-surface-water/tiles2021/occurrence/{z}/{x}/{y}.png',
        static: true, period: '1984–2021 (tổng hợp)', step: 'Tổng hợp nhiều năm', resolution: '30 m (Landsat)', maxNativeZoom: 13,
        docs: 'https://global-surface-water.appspot.com/download', opacity: 75, blend: 'normal',
        reads: 'Tỷ lệ thời gian một pixel là mặt nước trong chuỗi Landsat; nhận diện ao đầm, bãi triều, sông.',
        limits: 'Ảnh RGB hiển thị, không dùng để tính toán (theo JRC); tổng hợp nhiều năm, không theo từng năm.'
    },
    {
        key: 'jrc-change', category: 'water', name: 'JRC GSW · Thay đổi tần suất mặt nước',
        provider: 'EC JRC / Google', type: 'xyz', url: 'https://storage.googleapis.com/global-surface-water/tiles2021/change/{z}/{x}/{y}.png',
        static: true, period: 'So sánh hai giai đoạn trong 1984–2021', step: 'Hai giai đoạn', resolution: '30 m (Landsat)', maxNativeZoom: 13,
        docs: 'https://global-surface-water.appspot.com/download', opacity: 75, blend: 'normal',
        reads: 'Tăng/giảm tần suất mặt nước giữa giai đoạn đầu và giai đoạn sau; hữu ích cho bồi tụ/xói lở, nuôi trồng.',
        limits: 'Hiển thị RGB; xem định nghĩa giai đoạn trong tài liệu JRC trước khi trích dẫn.'
    },
    {
        key: 'sst', category: 'ocean', name: 'GHRSST MUR · Nhiệt độ mặt nước biển',
        provider: 'NASA GIBS', type: 'wms', url: GIBS_WMS_3857, layer: 'GHRSST_L4_MUR_Sea_Surface_Temperature',
        gibsId: 'GHRSST_L4_MUR_Sea_Surface_Temperature', step: 'Hằng ngày', resolution: '~1 km',
        fallback: [{ start: '2002-06-01', end: null, period: 'P1D' }], opacity: 70, blend: 'normal',
        reads: 'SST nội suy L4 hằng ngày; nhận diện nước trồi Nam Trung Bộ, sóng nhiệt biển.',
        limits: 'Sản phẩm nội suy; có ngày trống trong chuỗi (xem độ phủ).'
    },
    {
        key: 'chlorophyll', category: 'ocean', name: 'Aqua MODIS · Diệp lục-a',
        provider: 'NASA GIBS', type: 'wms', url: GIBS_WMS_3857, layer: 'MODIS_Aqua_L2_Chlorophyll_A',
        gibsId: 'MODIS_Aqua_L2_Chlorophyll_A', step: 'Hằng ngày', resolution: '1 km',
        fallback: [{ start: '2002-07-04', end: null, period: 'P1D' }], opacity: 70, blend: 'multiply',
        reads: 'Nồng độ diệp lục-a bề mặt; tín hiệu năng suất sinh học, nở hoa tảo.',
        limits: 'Ven bờ nước đục dễ sai; nhiều vùng trống do mây.'
    },
    {
        key: 'gebco', category: 'datum', name: 'GEBCO · Độ sâu & địa hình',
        provider: 'GEBCO / BODC', type: 'wms', url: 'https://wms.gebco.net/mapserv', layer: 'GEBCO_LATEST_2',
        static: true, period: 'Lưới GEBCO mới nhất', step: 'Tĩnh', resolution: '15 giây cung (~450 m)',
        docs: 'https://www.gebco.net/data-products/gebco-web-services/web-map-service', opacity: 65, blend: 'normal',
        verticalDatum: 'Theo tài liệu GEBCO Grid (không chuyển đổi trong ứng dụng)',
        reads: 'Độ sâu đáy biển và cao độ địa hình tô màu; định hướng thềm lục địa, hẻm ngầm.',
        limits: 'Không dùng cho hàng hải hay an toàn trên biển (theo GEBCO).'
    },
    {
        key: 'temperature', category: 'weather', name: 'MODIS Terra · Nhiệt độ bề mặt đất (ngày)',
        provider: 'NASA GIBS', type: 'wms', url: GIBS_WMS_3857, layer: 'MODIS_Terra_Land_Surface_Temp_Day',
        gibsId: 'MODIS_Terra_Land_Surface_Temp_Day', step: 'Hằng ngày', resolution: '1 km',
        fallback: [{ start: '2000-03-05', end: null, period: 'P1D' }], opacity: 65, blend: 'multiply',
        reads: 'Nhiệt độ bề mặt đất ban ngày; đảo nhiệt đô thị, đất trống.',
        limits: 'Nhiệt độ bề mặt, không phải nhiệt độ không khí; trống dưới mây.'
    },
    {
        key: 'lst-monthly', category: 'weather', name: 'MODIS Terra · Nhiệt độ bề mặt đất (tháng)',
        provider: 'NASA GIBS', type: 'wms', url: GIBS_WMS_3857, layer: 'MODIS_Terra_L3_Land_Surface_Temp_Monthly_Day',
        gibsId: 'MODIS_Terra_L3_Land_Surface_Temp_Monthly_Day', step: 'Hằng tháng', resolution: '~5 km',
        fallback: [{ start: '2000-03-01', end: '2026-09-01', period: 'P1M' }], opacity: 65, blend: 'multiply',
        reads: 'LST trung bình tháng; ít trống hơn lớp ngày, hợp so sánh giữa các năm.',
        limits: 'Độ phân giải thô; không thấy chi tiết đô thị nhỏ.'
    },
    {
        key: 'precip', category: 'weather', name: 'GPM IMERG · Cường độ mưa',
        provider: 'NASA GIBS', type: 'wms', url: GIBS_WMS_3857, layer: 'IMERG_Precipitation_Rate',
        gibsId: 'IMERG_Precipitation_Rate', step: 'Hằng ngày', resolution: '0,1° (~11 km)',
        fallback: [{ start: '2000-06-01', end: null, period: 'P1D' }], opacity: 70, blend: 'normal',
        reads: 'Mưa từ vệ tinh; đối chiếu với ngập, bão, lũ.',
        limits: 'Ước tính vệ tinh, cần đối chiếu trạm đo mưa mặt đất.'
    },
    {
        key: 'aod', category: 'air', name: 'MODIS · Độ dày quang học sol khí (AOD)',
        provider: 'NASA GIBS', type: 'wms', url: GIBS_WMS_3857, layer: 'MODIS_Combined_Value_Added_AOD',
        gibsId: 'MODIS_Combined_Value_Added_AOD', step: 'Hằng ngày', resolution: '~10 km',
        fallback: [{ start: '2017-04-19', end: null, period: 'P1D' }], opacity: 65, blend: 'multiply',
        reads: 'Mức sol khí cột khí quyển; khói cháy, bụi, ô nhiễm vùng.',
        limits: 'Không phải nồng độ PM2.5 mặt đất; trống dưới mây.'
    },
    {
        key: 'fires', category: 'hazard', name: 'MODIS Terra · Dị thường nhiệt',
        provider: 'NASA GIBS', type: 'wms', url: GIBS_WMS_3857, layer: 'MODIS_Terra_Thermal_Anomalies_All',
        gibsId: 'MODIS_Terra_Thermal_Anomalies_All', step: 'Hằng ngày', resolution: '1 km',
        fallback: [{ start: '2000-02-24', end: null, period: 'P1D' }], opacity: 90, blend: 'screen',
        reads: 'Điểm nóng nhiệt vệ tinh trong ngày.',
        limits: 'Dấu hiệu nhiệt, không xác nhận cháy hay diện tích cháy.'
    },
    {
        key: 'fires-viirs', category: 'hazard', name: 'VIIRS · Dị thường nhiệt 375 m',
        provider: 'NASA GIBS', type: 'wms', url: GIBS_WMS_3857, layer: 'VIIRS_SNPP_Thermal_Anomalies_375m_All',
        gibsId: 'VIIRS_SNPP_Thermal_Anomalies_375m_All', step: 'Hằng ngày', resolution: '375 m',
        fallback: [{ start: '2012-01-19', end: null, period: 'P1D' }], opacity: 90, blend: 'screen',
        reads: 'Điểm nóng chi tiết hơn MODIS.',
        limits: 'Dấu hiệu nhiệt, cần ảnh nền và hiện trường để xác nhận.'
    },
    {
        key: 'population', category: 'population', name: 'SEDAC GPWv4 · Mật độ dân số',
        provider: 'NASA GIBS (SEDAC)', type: 'wms', url: GIBS_WMS_3857, layer: 'GPW_Population_Density_2020',
        yearSeries: { 2000: 'GPW_Population_Density_2000', 2005: 'GPW_Population_Density_2005', 2010: 'GPW_Population_Density_2010', 2015: 'GPW_Population_Density_2015', 2020: 'GPW_Population_Density_2020' },
        step: '5 năm (2000–2020)', resolution: '~1 km', opacity: 65, blend: 'multiply',
        reads: 'Mật độ dân số theo mốc 5 năm; đối chiếu áp lực đô thị hóa lên vùng ven biển.',
        limits: 'Dữ liệu mô hình theo đơn vị hành chính; không cập nhật sau 2020.'
    }
];
const environmentalCatalogByKey = Object.fromEntries(environmentalCatalog.map(entry => [entry.key, entry]));

/* ---------- Coverage engine ---------- */
const coverageCache = new Map();

function parseGibsDomain(xmlText) {
    const domain = (xmlText.match(/<Domain>([^<]*)<\/Domain>/) || [])[1];
    if (!domain) throw new Error('Phản hồi DescribeDomains không có phần tử Domain.');
    return domain.split(',').map(part => part.trim()).filter(Boolean).map(part => {
        const [start, end = start, period = 'P1D'] = part.split('/');
        return { start: start.slice(0, 10), end: end.slice(0, 10), period };
    });
}

async function getCatalogCoverage(entry) {
    if (entry.static) return { kind: 'static', ranges: [], source: 'static', note: entry.period };
    if (entry.yearSeries) {
        return { kind: 'series', years: Object.keys(entry.yearSeries).map(Number).sort((a, b) => a - b), source: 'catalog', ranges: [] };
    }
    if (coverageCache.has(entry.gibsId)) return coverageCache.get(entry.gibsId);
    const params = new URLSearchParams({
        SERVICE: 'WMTS', REQUEST: 'DescribeDomains', VERSION: '1.0.0',
        LAYER: entry.gibsId, TILEMATRIXSET: 'GoogleMapsCompatible_Level6', TIME: 'all'
    });
    let coverage;
    try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        const response = await fetch(`${GIBS_WMTS_3857}?${params}`, { signal: controller.signal });
        clearTimeout(timer);
        if (!response.ok) throw new Error(`GIBS trả về HTTP ${response.status}`);
        const ranges = parseGibsDomain(await response.text());
        if (ranges.some(range => range.period.startsWith('P1000Y'))) {
            coverage = { kind: 'static', ranges: [], source: 'live', note: 'Lớp không theo thời gian' };
        } else {
            coverage = { kind: 'ranges', ranges, source: 'live', fetchedAt: new Date().toISOString() };
        }
    } catch (error) {
        coverage = {
            kind: 'ranges', ranges: entry.fallback || [], source: 'fallback',
            error: error.name === 'AbortError' ? 'Hết thời gian chờ GIBS' : (error.message || String(error))
        };
    }
    coverageCache.set(entry.gibsId, coverage);
    return coverage;
}

function todayIso() {
    return new Date().toISOString().slice(0, 10);
}

function rangeBounds(range) {
    const start = Date.parse(`${range.start}T00:00:00Z`);
    const end = Date.parse(`${(range.end || todayIso())}T00:00:00Z`);
    return [start, end];
}

function alignDateToRange(isoDate, range) {
    const period = range.period || 'P1D';
    const year = isoDate.slice(0, 4);
    let aligned = isoDate;
    if (/^P\d+Y$/.test(period)) aligned = `${year}-${range.start.slice(5, 10)}`;
    else if (/^P\d+M$/.test(period)) aligned = `${isoDate.slice(0, 7)}-${range.start.slice(8, 10)}`;
    else {
        const stepDays = Number((period.match(/^P(\d+)D$/) || [])[1] || 1);
        if (stepDays > 1) {
            const [start] = rangeBounds(range);
            const t = Date.parse(`${isoDate}T00:00:00Z`);
            const steps = Math.floor((t - start) / (stepDays * 86400000));
            aligned = new Date(start + steps * stepDays * 86400000).toISOString().slice(0, 10);
        }
    }
    const [start, end] = rangeBounds(range);
    const t = Date.parse(`${aligned}T00:00:00Z`);
    if (t < start) return range.start;
    if (t > end) return range.end || todayIso();
    return aligned;
}

function snapDateToCoverage(isoDate, ranges) {
    const t = Date.parse(`${isoDate}T00:00:00Z`);
    let nearest = null;
    for (const range of ranges) {
        const [start, end] = rangeBounds(range);
        if (t >= start && t <= end) return { date: alignDateToRange(isoDate, range), inCoverage: true };
        const candidate = t < start
            ? { distance: start - t, date: range.start }
            : { distance: t - end, date: range.end || todayIso() };
        if (!nearest || candidate.distance < nearest.distance) nearest = candidate;
    }
    return nearest ? { date: nearest.date, inCoverage: false } : { date: isoDate, inCoverage: false, unknown: true };
}

function nearestSeriesYear(years, year) {
    return years.reduce((best, candidate) =>
        Math.abs(candidate - year) < Math.abs(best - year) ? candidate : best, years[0]);
}

/* Called by updateEnvironmentalLayerDate(); returns the date that will really be requested. */
function resolveCoverageDate(config, requestedDate) {
    if (!config || !requestedDate) return requestedDate;
    if (config.yearSeries) {
        const years = Object.keys(config.yearSeries).map(Number).sort((a, b) => a - b);
        const requestedYear = Number(requestedDate.slice(0, 4));
        const appliedYear = nearestSeriesYear(years, requestedYear);
        config.layerName = config.yearSeries[appliedYear];
        config.coverageState = { requested: requestedDate, applied: String(appliedYear), inCoverage: appliedYear === requestedYear };
        return `${appliedYear}-01-01`;
    }
    const ranges = config.coverage?.ranges;
    if (!ranges || !ranges.length) return requestedDate;
    const snapped = snapDateToCoverage(requestedDate, ranges);
    config.coverageState = { requested: requestedDate, applied: snapped.date, inCoverage: snapped.inCoverage };
    return snapped.date;
}

function coverageYearSet(config) {
    if (config.yearSeries) return new Set(Object.keys(config.yearSeries).map(Number));
    const ranges = config.coverage?.ranges;
    if (!ranges || !ranges.length) return null;
    const years = new Set();
    ranges.forEach(range => {
        const first = Number(range.start.slice(0, 4));
        const last = Number((range.end || todayIso()).slice(0, 4));
        for (let year = first; year <= last; year += 1) years.add(year);
    });
    return years;
}

function layerYearBounds(config) {
    const years = coverageYearSet(config);
    if (!years || !years.size) return [config.minYear || 2000, MONITOR_CURRENT_YEAR];
    return [Math.min(...years), Math.max(...years)];
}

function compressYears(years) {
    const sorted = [...years].sort((a, b) => a - b);
    const parts = [];
    let start = sorted[0];
    let previous = sorted[0];
    for (let index = 1; index <= sorted.length; index += 1) {
        const year = sorted[index];
        if (year === previous + 1) { previous = year; continue; }
        parts.push(start === previous ? String(start) : `${start}–${previous}`);
        start = year;
        previous = year;
    }
    return parts.filter(part => part !== 'undefined').join(', ');
}

function describeCoverage(coverage, entry) {
    if (!coverage) return 'Chưa kiểm tra độ phủ';
    if (coverage.kind === 'static') return coverage.note || entry?.period || 'Lớp tĩnh';
    if (coverage.kind === 'series') return `Các năm: ${coverage.years.join(', ')}`;
    if (!coverage.ranges.length) return 'Không xác định được độ phủ';
    const first = coverage.ranges[0].start;
    const lastRange = coverage.ranges[coverage.ranges.length - 1];
    const last = lastRange.end || 'nay';
    const gaps = coverage.ranges.length - 1;
    return `${first} → ${last}${gaps ? ` · ${gaps} khoảng trống` : ''}`;
}

function attachCatalogMetadata(config, catalogKey) {
    const entry = environmentalCatalogByKey[catalogKey];
    if (!entry) return;
    config.catalogKey = entry.key;
    config.resolution = entry.resolution;
    config.temporalStep = entry.step;
    config.maxNativeZoom = entry.maxNativeZoom;
    if (entry.yearSeries) config.yearSeries = entry.yearSeries;
    if (entry.static) config.period = entry.period;
    if (entry.gibsId && coverageCache.has(entry.gibsId)) config.coverage = coverageCache.get(entry.gibsId);
    else if (entry.fallback) {
        config.coverage = { kind: 'ranges', ranges: entry.fallback, source: 'fallback', error: 'Chưa kiểm tra lại sau khi mở project' };
        getCatalogCoverage(entry).then(coverage => {
            config.coverage = coverage;
            renderEnvironmentalOverlays();
        });
    }
}

window.addCatalogLayer = async function(key, options = {}) {
    const entry = environmentalCatalogByKey[key];
    if (!entry) {
        setEnvironmentalStatus('Không nhận diện được lớp trong danh mục.', true);
        return null;
    }
    setEnvironmentalStatus(`Đang kiểm tra độ phủ thời gian của “${entry.name}”…`);
    const coverage = await getCatalogCoverage(entry);
    let requestedDate = options.date;
    if (!requestedDate) {
        try { requestedDate = getEnvironmentalDate(); } catch (error) { requestedDate = todayIso(); }
    }
    const config = {
        id: ++environmentalOverlayId,
        name: entry.name,
        category: entry.category,
        type: entry.type,
        url: entry.url,
        layerName: entry.layer || '',
        timeParameter: entry.gibsId ? 'TIME' : '',
        date: '',
        opacity: entry.opacity,
        visible: true,
        errors: 0,
        temporalEnabled: !entry.static,
        minYear: 2000,
        blendMode: entry.blend || 'normal',
        source: entry.provider,
        sourceUrl: entry.docs || (entry.gibsId ? GIBS_DOCS : entry.url),
        verticalDatum: entry.verticalDatum || 'Không áp dụng',
        crs: 'EPSG:3857 (dịch vụ hiển thị)',
        layer: null
    };
    attachCatalogMetadata(config, key);
    config.coverage = coverage.kind === 'static' ? null : coverage;
    if (coverage.kind === 'ranges' && coverage.ranges.length) config.minYear = Number(coverage.ranges[0].start.slice(0, 4));
    if (!entry.static) config.date = resolveCoverageDate(config, requestedDate);
    configureEnvironmentalPane(config);
    config.layer = makeEnvironmentalLayer(config);
    config.layer.on('tileerror', () => {
        config.errors += 1;
        renderEnvironmentalOverlays();
        setEnvironmentalStatus(`${entry.provider} không trả ô ảnh cho “${config.name}”${config.date ? ` ở ${config.date}` : ''}. Có thể do ngày không có ảnh, mạng hoặc CORS.`, true);
    });
    registerEnvironmentalLayer(config);
    if (!options.keepOthers && typeof enforceExclusiveRaster === 'function') enforceExclusiveRaster(config);
    const snapNote = config.coverageState && !config.coverageState.inCoverage
        ? ` Ngày ${config.coverageState.requested} ngoài độ phủ nên đã lấy ${config.coverageState.applied}.`
        : '';
    const coverageNote = coverage.source === 'fallback'
        ? ` Không đọc được độ phủ trực tuyến (${coverage.error}); đang dùng độ phủ cấu hình sẵn.`
        : '';
    setEnvironmentalStatus(`Đã nạp “${config.name}”${config.date ? ` · ${config.date}` : ''}.${snapNote}${coverageNote}`, coverage.source === 'fallback');
    return config;
};

/* Old preset buttons and saved scripts keep working through the catalog. */
window.addEnvironmentalPreset = function(product) {
    return window.addCatalogLayer(product);
};

/* ---------- Catalog UI ---------- */
function renderEnvironmentalCatalog() {
    const container = document.getElementById('env-catalog');
    if (!container) return;
    container.replaceChildren();
    const order = ['imagery', 'ecosystem', 'landcover', 'water', 'ocean', 'datum', 'weather', 'air', 'hazard', 'population'];
    order.forEach(category => {
        const entries = environmentalCatalog.filter(entry => entry.category === category);
        if (!entries.length) return;
        const group = document.createElement('details');
        group.className = 'env-catalog-group';
        group.open = ['ecosystem', 'landcover', 'water', 'ocean'].includes(category);
        group.style.setProperty('--cat-color', environmentalColors[category]);
        const summary = document.createElement('summary');
        const swatch = document.createElement('i');
        swatch.className = 'cat-swatch';
        const label = document.createElement('span');
        label.textContent = environmentalCategoryNames[category] || category;
        const count = document.createElement('span');
        count.className = 'env-catalog-count';
        count.textContent = String(entries.length);
        summary.append(swatch, label, count);
        group.appendChild(summary);
        entries.forEach(entry => {
            const row = document.createElement('div');
            row.className = 'env-catalog-item';
            row.dataset.key = entry.key;
            const text = document.createElement('div');
            text.className = 'env-catalog-text';
            const name = document.createElement('strong');
            name.textContent = entry.name;
            const meta = document.createElement('span');
            meta.className = 'env-catalog-meta';
            meta.textContent = `${entry.provider} · ${entry.resolution} · ${entry.step}`;
            const coverageLine = document.createElement('span');
            coverageLine.className = 'env-catalog-coverage';
            const cached = entry.gibsId ? coverageCache.get(entry.gibsId) : null;
            coverageLine.textContent = entry.static
                ? `Độ phủ: ${entry.period}`
                : entry.yearSeries
                    ? `Độ phủ: ${Object.keys(entry.yearSeries).join(', ')}`
                    : cached
                        ? `Độ phủ${cached.source === 'live' ? ' (trực tuyến)' : ' (cấu hình sẵn)'}: ${describeCoverage(cached)}`
                        : `Độ phủ (cấu hình sẵn): ${describeCoverage({ kind: 'ranges', ranges: entry.fallback || [] })}`;
            const info = document.createElement('details');
            info.className = 'env-catalog-info';
            const infoSummary = document.createElement('summary');
            infoSummary.textContent = 'Đọc được gì / giới hạn';
            const reads = document.createElement('p');
            reads.textContent = `✓ ${entry.reads}`;
            const limits = document.createElement('p');
            limits.textContent = `⚠ ${entry.limits}`;
            info.append(infoSummary, reads, limits);
            text.append(name, meta, coverageLine, info);
            const add = document.createElement('button');
            add.type = 'button';
            add.className = 'env-catalog-add';
            add.textContent = '+';
            add.title = `Thêm lớp ${entry.name}`;
            add.setAttribute('aria-label', `Thêm lớp ${entry.name}`);
            add.addEventListener('click', async () => {
                add.disabled = true;
                try { await window.addCatalogLayer(entry.key); } finally { add.disabled = false; }
            });
            row.append(text, add);
            group.appendChild(row);
        });
        container.appendChild(group);
    });
}

async function prefetchCatalogCoverage() {
    for (const entry of environmentalCatalog.filter(item => item.gibsId)) {
        if (coverageCache.has(entry.gibsId)) continue;
        await getCatalogCoverage(entry);
        const line = document.querySelector(`.env-catalog-item[data-key="${entry.key}"] .env-catalog-coverage`);
        const coverage = coverageCache.get(entry.gibsId);
        if (line && coverage) {
            line.textContent = `Độ phủ${coverage.source === 'live' ? ' (trực tuyến)' : ' (cấu hình sẵn)'}: ${describeCoverage(coverage)}`;
            line.classList.toggle('is-fallback', coverage.source !== 'live');
        }
    }
}

/* ---------- Layer card coverage badge ---------- */
function appendLayerCoverageBadge(item, config) {
    if (config.role === 'basemap') return;
    const badge = document.createElement('div');
    badge.className = 'layer-coverage-badge';
    if (config.period && !config.temporalEnabled) {
        badge.classList.add('is-static');
        badge.textContent = `Tổng hợp: ${config.period}`;
    } else if (config.yearSeries) {
        const state = config.coverageState;
        badge.classList.add(state && !state.inCoverage ? 'is-snapped' : 'is-ok');
        badge.textContent = state && !state.inCoverage
            ? `Năm ${state.requested.slice(0, 4)} không có · đang hiện mốc ${state.applied}`
            : `Mốc ${config.date.slice(0, 4)} · có các năm ${Object.keys(config.yearSeries).join(', ')}`;
    } else if (config.coverage?.ranges?.length) {
        const state = config.coverageState;
        badge.classList.add(state && !state.inCoverage ? 'is-snapped' : 'is-ok');
        const coverageText = describeCoverage(config.coverage);
        badge.textContent = state && !state.inCoverage
            ? `Ngoài độ phủ · lấy ${state.applied} (độ phủ ${coverageText})`
            : `Có dữ liệu · độ phủ ${coverageText}`;
        if (config.coverage.source === 'fallback') {
            badge.classList.add('is-fallback');
            badge.title = `Độ phủ cấu hình sẵn: ${config.coverage.error || 'chưa kiểm tra trực tuyến'}`;
        }
    } else if (config.temporalEnabled) {
        badge.classList.add('is-unknown');
        badge.textContent = 'Chưa biết độ phủ thời gian của dịch vụ này';
    } else {
        return;
    }
    const phase = config.date ? phaseForYear(Number(config.date.slice(0, 4))) : null;
    if (phase) {
        const chip = document.createElement('span');
        chip.className = `phase-chip ${phase.className}`;
        chip.textContent = phase.label;
        badge.prepend(chip);
    }
    item.appendChild(badge);
}

/* ---------- Coverage timeline ---------- */
function renderCoverageTimeline() {
    const container = document.getElementById('coverage-timeline');
    const summary = document.getElementById('coverage-summary');
    if (!container) return;
    container.replaceChildren();
    const axisStart = 2000;
    const axisEnd = MONITOR_CURRENT_YEAR;
    const span = axisEnd - axisStart + 1;
    const position = year => `${((Math.min(Math.max(year, axisStart), axisEnd + 1) - axisStart) / span) * 100}%`;
    const layers = environmentalOverlays.filter(config => config.role !== 'basemap' && (config.coverage?.ranges?.length || config.yearSeries || config.period));
    const syncYear = window.environmentalSyncYear || Number(document.getElementById('workspace-time-slider')?.value) || axisEnd;

    const axis = document.createElement('div');
    axis.className = 'coverage-axis';
    MONITOR_PHASES.forEach(phase => {
        const band = document.createElement('span');
        band.className = `coverage-phase-band ${phase.className}`;
        band.style.left = position(phase.start);
        band.style.width = `calc(${position(phase.end + 1)} - ${position(phase.start)})`;
        band.textContent = phase.label;
        axis.appendChild(band);
    });
    container.appendChild(axis);

    if (!layers.length) {
        const empty = document.createElement('p');
        empty.className = 'coverage-empty';
        empty.textContent = 'Thêm lớp từ danh mục để xem năm nào có dữ liệu.';
        container.appendChild(empty);
        if (summary) summary.textContent = 'Chưa có lớp';
        return;
    }

    layers.forEach(config => {
        const row = document.createElement('div');
        row.className = `coverage-row${config.visible ? '' : ' is-hidden-layer'}`;
        row.style.setProperty('--cat-color', environmentalColors[config.category] || environmentalColors.other);
        const label = document.createElement('span');
        label.className = 'coverage-label';
        label.textContent = config.name;
        label.title = config.name;
        const track = document.createElement('div');
        track.className = 'coverage-track';
        if (config.yearSeries) {
            Object.keys(config.yearSeries).map(Number).forEach(year => {
                const dot = document.createElement('i');
                dot.className = 'coverage-dot';
                dot.style.left = `calc(${position(year)} + ${50 / span}%)`;
                dot.title = String(year);
                track.appendChild(dot);
            });
        } else if (config.coverage?.ranges?.length) {
            config.coverage.ranges.forEach(range => {
                const startYear = Number(range.start.slice(0, 4)) + (Number(range.start.slice(5, 7)) - 1) / 12;
                const endIso = range.end || todayIso();
                const endYear = Number(endIso.slice(0, 4)) + Number(endIso.slice(5, 7)) / 12;
                const bar = document.createElement('i');
                bar.className = `coverage-bar${config.coverage.source === 'fallback' ? ' is-fallback' : ''}`;
                bar.style.left = position(startYear);
                bar.style.width = `calc(${position(endYear)} - ${position(startYear)})`;
                bar.title = `${range.start} → ${range.end || 'nay'} (${range.period})`;
                track.appendChild(bar);
            });
        } else {
            const bar = document.createElement('i');
            bar.className = 'coverage-bar is-static';
            bar.style.left = '0';
            bar.style.width = '100%';
            bar.title = config.period;
            track.appendChild(bar);
        }
        if (config.date && config.temporalEnabled) {
            const marker = document.createElement('b');
            marker.className = `coverage-current${config.coverageState && !config.coverageState.inCoverage ? ' is-snapped' : ''}`;
            const year = Number(config.date.slice(0, 4)) + (Number(config.date.slice(5, 7)) - 0.5) / 12;
            marker.style.left = position(year);
            marker.title = `Đang hiển thị ${config.date}`;
            track.appendChild(marker);
        }
        row.append(label, track);
        container.appendChild(row);
    });

    const cursor = document.createElement('div');
    cursor.className = 'coverage-cursor';
    cursor.style.left = `calc(var(--coverage-label-width) + (100% - var(--coverage-label-width)) * ${(syncYear + 0.5 - axisStart) / span})`;
    cursor.title = `Năm đồng bộ ${syncYear}`;
    container.appendChild(cursor);

    const ticks = document.createElement('div');
    ticks.className = 'coverage-ticks';
    [2000, 2005, 2010, 2015, 2020, axisEnd].forEach(year => {
        const tick = document.createElement('span');
        tick.style.left = `calc(${position(year)} + ${50 / span}%)`;
        tick.textContent = String(year);
        ticks.appendChild(tick);
    });
    container.appendChild(ticks);

    const common = commonCoverageYears();
    if (summary) {
        summary.textContent = common.layerCount < 2
            ? `${layers.length} lớp`
            : common.years.size
                ? `Năm chung: ${compressYears(common.years)}`
                : 'Không có năm chung';
    }
}

function commonCoverageYears() {
    const temporal = environmentalOverlays.filter(config => config.role !== 'basemap' && config.temporalEnabled);
    const sets = temporal.map(coverageYearSet).filter(Boolean);
    if (!sets.length) return { years: new Set(), layerCount: 0 };
    const years = new Set([...sets[0]].filter(year => sets.every(set => set.has(year))));
    return { years, layerCount: sets.length };
}

/* ---------- Year pair compare (swipe one layer between two years) ---------- */
function updateYearPairOptions() {
    const select = document.getElementById('year-pair-layer');
    if (!select) return;
    const previous = select.value;
    select.replaceChildren();
    const candidates = environmentalOverlays.filter(config => config.role !== 'basemap' && config.temporalEnabled && (config.type === 'wms' || config.type === 'xyz'));
    if (!candidates.length) {
        const option = document.createElement('option');
        option.value = '';
        option.textContent = 'Thêm lớp có thời gian trước';
        select.appendChild(option);
        select.disabled = true;
        return;
    }
    select.disabled = false;
    candidates.forEach(config => {
        const option = document.createElement('option');
        option.value = String(config.id);
        option.textContent = config.name;
        select.appendChild(option);
    });
    if (candidates.some(config => String(config.id) === previous)) select.value = previous;
}

window.createYearPairCompare = function() {
    const status = document.getElementById('year-pair-status');
    const id = Number(document.getElementById('year-pair-layer')?.value);
    const yearA = Number(document.getElementById('year-pair-a')?.value);
    const yearB = Number(document.getElementById('year-pair-b')?.value);
    const original = environmentalOverlays.find(config => config.id === id);
    const say = text => { if (status) status.textContent = text; };
    if (!original) return say('Chọn một lớp có thời gian.');
    if (!Number.isInteger(yearA) || !Number.isInteger(yearB) || yearA === yearB) return say('Nhập hai năm khác nhau.');
    const keepMonthDay = (original.date || `${yearA}-01-01`).slice(4);
    if (!original.visible) window.LayerManager.toggle(original.id, true);
    updateEnvironmentalLayerDate(original, `${yearA}${keepMonthDay}`);
    if (!window.LayerManager.duplicate(original.id)) return say('Không nhân đôi được lớp này.');
    const clone = environmentalOverlays[environmentalOverlays.length - 1];
    updateEnvironmentalLayerDate(clone, `${yearB}${keepMonthDay}`);
    clone.name = `${original.name.replace(/ · \d{4}.*$/, '')} · ${clone.date.slice(0, 4)}`;
    original.name = `${original.name.replace(/ · \d{4}.*$/, '')} · ${original.date.slice(0, 4)}`;
    renderEnvironmentalOverlays();
    const left = document.getElementById('environment-compare-left');
    const right = document.getElementById('environment-compare-right');
    if (left && right) {
        left.value = String(original.id);
        right.value = String(clone.id);
        window.toggleEnvironmentalCompare();
    }
    const notes = [original, clone]
        .filter(config => config.coverageState && !config.coverageState.inCoverage)
        .map(config => `${config.coverageState.requested.slice(0, 4)} → ${config.coverageState.applied}`);
    say(`Đang swipe ${original.date} (trái) và ${clone.date} (phải).${notes.length ? ` Năm ngoài độ phủ đã chuyển: ${notes.join('; ')}.` : ''} Kéo thanh “Vị trí đường chia” để so sánh.`);
};

/* ---------- Time badge ---------- */
function updateTimeBadge() {
    const badge = document.getElementById('map-time-badge');
    if (!badge) return;
    const temporal = environmentalOverlays.filter(config => config.visible && config.role !== 'basemap' && config.temporalEnabled && config.date);
    badge.replaceChildren();
    if (!temporal.length) {
        badge.hidden = true;
        return;
    }
    badge.hidden = false;
    const syncYear = window.environmentalSyncYear || Number(temporal[0].date.slice(0, 4));
    const phase = phaseForYear(syncYear);
    const year = document.createElement('strong');
    year.textContent = String(syncYear);
    const phaseChip = document.createElement('span');
    phaseChip.className = `phase-chip ${phase?.className || ''}`;
    phaseChip.textContent = phase ? `Giai đoạn ${phase.label}` : 'Ngoài giai đoạn';
    const snapped = temporal.filter(config => config.coverageState && !config.coverageState.inCoverage).length;
    const detail = document.createElement('span');
    detail.className = 'map-time-detail';
    const years = [...new Set(temporal.map(config => config.date.slice(0, 4)))].sort();
    detail.textContent = `${temporal.length} lớp thời gian · đang hiện ${years.join(', ')}${snapped ? ` · ${snapped} lớp đã chuyển năm gần nhất` : ''}`;
    badge.append(year, phaseChip, detail);
}

/* ---------- Automatic legend ---------- */
window.toggleMapLegend = function() {
    const legend = document.getElementById('map-legend');
    if (!legend) return;
    legend.classList.toggle('is-collapsed');
    const button = legend.querySelector('.map-legend-toggle');
    if (button) button.setAttribute('aria-expanded', String(!legend.classList.contains('is-collapsed')));
};

function renderMapLegend() {
    const legend = document.getElementById('map-legend');
    const body = document.getElementById('map-legend-body');
    if (!legend || !body) return;
    const visible = environmentalOverlays.filter(config => config.visible && config.role !== 'basemap').reverse();
    legend.hidden = visible.length === 0;
    body.replaceChildren();
    visible.forEach(config => {
        const row = document.createElement('div');
        row.className = 'map-legend-row';
        row.style.setProperty('--cat-color', environmentalColors[config.category] || environmentalColors.other);
        const swatch = document.createElement('i');
        swatch.className = 'cat-swatch';
        swatch.style.opacity = String(Math.max(0.25, config.opacity / 100));
        const text = document.createElement('div');
        const name = document.createElement('span');
        name.className = 'map-legend-name';
        name.textContent = config.name;
        const meta = document.createElement('span');
        meta.className = 'map-legend-meta';
        const when = config.temporalEnabled && config.date
            ? config.date
            : config.period || (config.featureCount !== undefined ? `${config.featureCount.toLocaleString('vi-VN')} đối tượng` : 'hiện hành');
        meta.textContent = `${environmentalCategoryNames[config.category] || config.category} · ${when}${config.coverageState && !config.coverageState.inCoverage ? ' · đã chuyển năm' : ''}`;
        text.append(name, meta);
        row.append(swatch, text);
        const entry = environmentalCatalogByKey[config.catalogKey];
        if (entry?.gibsId && config.date) {
            const link = document.createElement('a');
            link.href = `https://worldview.earthdata.nasa.gov/?l=${encodeURIComponent(config.layerName)}&t=${encodeURIComponent(config.date)}`;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.className = 'map-legend-link';
            link.textContent = 'Thang màu';
            link.title = 'Mở lớp này trong NASA Worldview để xem thang màu gốc';
            row.appendChild(link);
        }
        body.appendChild(row);
    });
}

/* ---------- Status bar ---------- */
const statusBarState = { latlng: null, elevation: null, loadingLayers: new Set(), lastUpdate: null };

function formatDms(value, positive, negative) {
    const hemisphere = value >= 0 ? positive : negative;
    const absolute = Math.abs(value);
    // Round once on total tenths of a second so 59.96″ never prints as 60.0″
    const tenths = Math.round(absolute * 36000);
    const degrees = Math.floor(tenths / 36000);
    const minutes = Math.floor((tenths % 36000) / 600);
    const seconds = ((tenths % 600) / 10).toFixed(1);
    return `${degrees}°${String(minutes).padStart(2, '0')}′${seconds.padStart(4, '0')}″${hemisphere}`;
}

function vn2000UtmFor(latlng) {
    if (typeof proj4 === 'undefined') return null;
    const zone = latlng.lng < 108 ? 48 : 49;
    const code = zone === 48 ? 'EPSG:3405' : 'EPSG:3406';
    if (!proj4.defs(code)) {
        proj4.defs(code, `+proj=utm +zone=${zone} +ellps=WGS84 +towgs84=-191.90441429,-39.30318279,-111.45032835,-0.00928836,0.01975479,-0.00427372,0.252906278 +units=m +no_defs`);
    }
    const [easting, northing] = proj4('EPSG:4326', code, [latlng.lng, latlng.lat]);
    return { zone, code, easting, northing };
}

function mapScaleDenominator() {
    const center = map.getCenter();
    const metersPerPixel = 40075016.686 * Math.cos(center.lat * Math.PI / 180) / (256 * Math.pow(2, map.getZoom()));
    return metersPerPixel / 0.00028;
}

let statusBarFrame = null;
function scheduleStatusBarUpdate() {
    if (statusBarFrame) return;
    statusBarFrame = requestAnimationFrame(() => {
        statusBarFrame = null;
        updateStatusBar();
    });
}

function setText(id, value, title) {
    const node = document.getElementById(id);
    if (!node) return;
    node.textContent = value;
    if (title !== undefined) node.title = title;
}

function updateStatusBar() {
    if (!map) return;
    const latlng = statusBarState.latlng || map.getCenter();
    const dms = document.getElementById('map-status-bar')?.dataset.coordFormat === 'dms';
    setText('sb-latlng', dms
        ? `${formatDms(latlng.lat, 'N', 'S')} ${formatDms(latlng.lng, 'E', 'W')}`
        : `${latlng.lat.toFixed(5)}, ${latlng.lng.toFixed(5)}`);
    const vn = vn2000UtmFor(latlng);
    if (vn) {
        setText('sb-vn2000-label', `VN-2000 / UTM ${vn.zone}N`);
        setText('sb-vn2000', `E ${Math.round(vn.easting).toLocaleString('vi-VN')} · N ${Math.round(vn.northing).toLocaleString('vi-VN')}`,
            `${vn.code} · tính bằng proj4 (7 tham số towgs84 theo EPSG). Hệ VN-2000 TM-3 địa phương có kinh tuyến trục khác.`);
    }
    setText('sb-scale', `1 : ${Math.round(mapScaleDenominator()).toLocaleString('vi-VN')}`,
        'Tỷ lệ tại tâm bản đồ, quy ước pixel 0,28 mm (OGC). Màn hình thực tế có thể khác.');
    const loading = statusBarState.loadingLayers.size;
    setText('sb-tiles', loading ? `Đang tải ${loading} lớp` : 'Đã tải xong');
    const tilesDot = document.getElementById('sb-tiles-dot');
    if (tilesDot) tilesDot.classList.toggle('is-busy', loading > 0);
    const online = navigator.onLine !== false;
    setText('sb-network', online ? 'Trực tuyến' : 'Ngoại tuyến');
    document.getElementById('sb-net-dot')?.classList.toggle('is-offline', !online);
    const syncYear = window.environmentalSyncYear;
    const phase = syncYear ? phaseForYear(syncYear) : null;
    const yearNode = document.getElementById('sb-sync-year');
    if (yearNode) {
        yearNode.textContent = syncYear ? `${syncYear}${phase ? ` · ${phase.label}` : ''}` : '—';
        yearNode.className = phase ? `phase-text ${phase.className}` : '';
    }
    if (statusBarState.lastUpdate) setText('sb-updated', statusBarState.lastUpdate.toLocaleTimeString('vi-VN'));
}

window.toggleStatusCoordFormat = function() {
    const bar = document.getElementById('map-status-bar');
    if (!bar) return;
    bar.dataset.coordFormat = bar.dataset.coordFormat === 'dms' ? 'decimal' : 'dms';
    updateStatusBar();
};

window.copyStatusCoordinates = async function() {
    const latlng = statusBarState.latlng || map.getCenter();
    const text = `${latlng.lat.toFixed(6)}, ${latlng.lng.toFixed(6)}`;
    try {
        await navigator.clipboard.writeText(text);
        setText('sb-copy-feedback', 'Đã sao chép');
    } catch (error) {
        setText('sb-copy-feedback', text);
    }
    setTimeout(() => setText('sb-copy-feedback', ''), 1800);
};

window.toggleStatusDetails = function() {
    const panel = document.getElementById('sb-details');
    const button = document.getElementById('sb-more-btn');
    if (!panel) return;
    panel.hidden = !panel.hidden;
    if (button) button.setAttribute('aria-expanded', String(!panel.hidden));
};

const elevationCache = new Map();
async function fetchElevation(latlng) {
    const key = `${latlng.lat.toFixed(4)},${latlng.lng.toFixed(4)}`;
    if (elevationCache.has(key)) return elevationCache.get(key);
    const response = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${latlng.lat.toFixed(5)}&longitude=${latlng.lng.toFixed(5)}`);
    if (!response.ok) throw new Error(`Open-Meteo Elevation HTTP ${response.status}`);
    const data = await response.json();
    const value = Array.isArray(data.elevation) ? Number(data.elevation[0]) : NaN;
    if (!Number.isFinite(value)) throw new Error('Không có giá trị cao độ');
    elevationCache.set(key, value);
    return value;
}

function getDatumOffset() {
    const raw = document.getElementById('datum-offset')?.value;
    if (raw === undefined || raw === null || String(raw).trim() === '') return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
}

function getTargetDatum() {
    return document.getElementById('datum-target')?.value || document.getElementById('environment-datum')?.value || 'Chưa khai báo';
}

function describeElevation(value, short = false) {
    const offset = getDatumOffset();
    const target = getTargetDatum();
    const base = short ? `${value.toFixed(1)} m EGM2008` : `${value.toFixed(1)} m (EGM2008)`;
    if (offset === null || target === 'EGM2008') return base;
    return short
        ? `${base} → ${(value + offset).toFixed(2)} m ${target.split(' ')[0]}*`
        : `${base} ≈ ${(value + offset).toFixed(2)} m (${target}, Δ do bạn nhập)`;
}

const ELEVATION_TOOLTIP = 'Copernicus DEM GLO-90 qua Open-Meteo. Mô hình bề mặt (DSM, gồm cả cây và nhà); cao độ theo EGM2008 (EPSG:3855) theo đặc tả Copernicus DEM. Dấu * = đã cộng Δ do bạn nhập.';
function showStatusElevation(value) {
    setText('sb-elevation', describeElevation(value, true), `${describeElevation(value)}\n${ELEVATION_TOOLTIP}`);
}

let elevationRequestTimer = null;
function requestStatusElevation(latlng) {
    clearTimeout(elevationRequestTimer);
    setText('sb-elevation', 'Đang lấy…');
    elevationRequestTimer = setTimeout(async () => {
        try {
            const value = await fetchElevation(latlng);
            statusBarState.elevation = { value, latlng };
            showStatusElevation(value);
        } catch (error) {
            setText('sb-elevation', 'Không lấy được', error.message || String(error));
        }
    }, 250);
}

function hookTileLoading(layer, key) {
    if (!(layer instanceof L.GridLayer) || layer._statusHooked) return;
    layer._statusHooked = true;
    layer.on('loading', () => { statusBarState.loadingLayers.add(key); scheduleStatusBarUpdate(); });
    layer.on('load', () => {
        statusBarState.loadingLayers.delete(key);
        statusBarState.lastUpdate = new Date();
        scheduleStatusBarUpdate();
    });
    layer.on('remove', () => { statusBarState.loadingLayers.delete(key); scheduleStatusBarUpdate(); });
}

/* ---------- Tide gauges (PSMSL RLR annual means, embedded) ---------- */
/* PSMSL Revised Local Reference (RLR) annual mean sea level, mm. Read 2026-10-13 from
 * https://psmsl.org/data/obtaining/rlr.annual.data/<id>.rlrdata
 * Columns: year:value(mm, -99999 = missing):missing-days flag(Y/N):attention flag.
 * Cite: Holgate et al. (2013) J. Coastal Res. 29(3):493-504; PSMSL (2026) Tide Gauge Data, retrieved 13 Oct 2026. */
const PSMSL_STATIONS = [
    { id: 841, name: 'Hòn Dấu', psmslName: 'HONDAU', lat: 20.667, lng: 106.8, region: 'Bắc Bộ (gốc hệ cao độ quốc gia)', raw: '1957:6920:N:000 1958:6910:N:000 1959:6914:N:000 1960:6932:N:000 1961:6922:N:000 1962:6892:N:000 1963:6869:N:000 1964:6943:N:000 1965:6942:N:000 1966:6957:N:000 1967:6928:N:000 1968:6904:Y:000 1969:6941:N:000 1970:6895:N:000 1971:6958:N:000 1972:6939:N:000 1973:6992:N:000 1974:6954:N:000 1975:6948:N:000 1976:6929:N:000 1977:6904:N:000 1978:6963:N:000 1979:6977:N:000 1980:6991:N:000 1981:6986:N:000 1982:6942:N:000 1983:6951:Y:000 1984:7109:N:000 1985:7079:N:000 1986:6961:Y:000 1987:6927:N:000 1988:6918:N:000 1989:6964:N:000 1990:6941:N:000 1991:6974:N:000 1992:6960:N:000 1993:6971:N:000 1994:6989:N:000 1995:6988:N:000 1996:7002:N:000 1997:7000:N:000 1998:6985:N:000 1999:7000:N:000 2000:7008:N:000 2001:7040:N:000 2002:6999:N:000 2003:7032:N:000 2004:6975:N:000 2005:6970:N:000 2006:7006:N:000 2007:6969:N:000 2008:7010:N:000 2009:7024:N:000 2010:7005:N:000 2011:7010:N:000 2012:7066:N:000 2013:7069:N:000' },
    { id: 1003, name: 'Hòn Ngư', psmslName: 'HONNGU', lat: 18.8, lng: 105.767, region: 'Bắc Trung Bộ', raw: '1962:7168:N:000 1963:7118:N:000 1964:7176:N:000 1965:7160:N:000 1966:-99999:N:000 1967:7153:N:000 1968:7099:N:000 1969:7155:N:000 1970:7175:N:000 1971:7184:N:000 1972:-99999:N:000 1973:7174:N:000 1974:7342:N:000 1975:-99999:N:000 1976:-99999:N:000 1977:7136:N:000 1978:-99999:N:000 1979:-99999:N:000 1980:-99999:N:000 1981:-99999:N:000 1982:-99999:N:000 1983:-99999:N:000 1984:7074:N:000 1985:7084:N:000 1986:7175:N:000 1987:-99999:N:000 1988:-99999:N:000 1989:-99999:N:000 1990:7126:N:000 1991:7189:Y:000 1992:7214:Y:000 1993:7183:N:000 1994:7143:N:000 1995:7128:N:000 1996:7043:N:000 1997:6986:N:000 1998:6999:N:000 1999:7006:N:000 2000:6918:N:000 2001:6924:N:000 2002:6864:N:000 2003:6946:N:000 2004:6911:N:000 2005:6889:N:000 2006:6945:N:000 2007:6936:N:000 2008:6906:N:000 2009:6964:N:000 2010:6950:N:000 2011:6930:N:000 2012:6930:N:000 2013:6957:N:000' },
    { id: 1475, name: 'Đà Nẵng', psmslName: 'DANANG', lat: 16.1, lng: 108.217, region: 'Trung Trung Bộ', raw: '1978:6956:N:000 1979:6957:N:000 1980:6966:N:000 1981:6999:N:000 1982:6878:N:000 1983:6918:N:000 1984:6939:N:000 1985:6927:N:000 1986:6964:N:000 1987:6927:N:000 1988:6961:N:000 1989:6965:N:000 1990:6971:N:000 1991:6954:N:000 1992:6936:N:000 1993:6921:N:000 1994:6964:N:000 1995:6968:N:000 1996:7000:N:000 1997:6963:N:000 1998:6945:N:000 1999:7020:N:000 2000:7013:N:000 2001:7053:N:000 2002:7011:N:000 2003:6999:N:000 2004:6980:N:000 2005:6978:N:000 2006:7022:N:000 2007:6989:N:000 2008:7026:N:000 2009:7055:N:000 2010:7015:N:000 2011:7043:N:000 2012:7036:N:000 2013:7077:N:000' },
    { id: 1449, name: 'Qui Nhơn', psmslName: 'QUINHON', lat: 13.767, lng: 109.25, region: 'Nam Trung Bộ', raw: '1977:7034:N:000 1978:7044:N:000 1979:7049:N:000 1980:7049:N:000 1981:7068:N:000 1982:7029:N:000 1983:7063:N:000 1984:7001:N:000 1985:7015:N:000 1986:-99999:N:000 1987:7011:N:000 1988:7091:N:000 1989:7098:N:000 1990:7104:N:000 1991:7106:N:000 1992:7049:Y:000 1993:6991:N:000 1994:6979:N:000 1995:6983:N:000 1996:7020:N:000 1997:6993:N:000 1998:6993:N:000 1999:7062:N:000 2000:7057:N:000 2001:7059:N:000 2002:7017:N:000 2003:7025:N:000 2004:6998:N:000 2005:6993:N:000 2006:7025:N:000 2007:7010:N:000 2008:7057:N:000 2009:7062:N:000 2010:7063:N:000 2011:7081:N:000 2012:7089:N:000 2013:7107:N:000' },
    { id: 2267, name: 'Qui Nhơn II', psmslName: 'QUI NHON II', lat: 13.775, lng: 109.255, region: 'Nam Trung Bộ', raw: '2008:6961:N:000 2009:6968:N:000 2010:-99999:N:000 2011:-99999:N:000 2012:6983:N:000 2013:6996:N:000 2014:6948:N:000 2015:6922:N:000 2016:6949:Y:000 2017:-99999:N:000 2018:-99999:N:000 2019:-99999:N:000 2020:6985:N:000 2021:6963:Y:000 2022:7036:N:000' },
    { id: 1495, name: 'Vũng Tàu', psmslName: 'VUNGTAU', lat: 10.333, lng: 107.067, region: 'Đông Nam Bộ', raw: '1979:6986:N:000 1980:6980:N:000 1981:7005:N:000 1982:6978:N:000 1983:6959:N:000 1984:7001:N:000 1985:6974:N:000 1986:6943:N:000 1987:6938:N:000 1988:6971:N:000 1989:7008:N:000 1990:6984:Y:000 1991:-99999:N:000 1992:7035:N:000 1993:7078:N:000 1994:7115:N:000 1995:7090:N:000 1996:7097:N:000 1997:6984:N:000 1998:7012:N:000 1999:7079:N:000 2000:7091:N:000 2001:7094:N:000 2002:7064:N:000 2003:7050:N:000 2004:7021:N:000 2005:6982:N:000 2006:7029:N:000 2007:7033:N:000 2008:7087:N:000 2009:7087:N:000 2010:7100:N:000 2011:7092:N:000 2012:7083:N:000 2013:7114:N:000' },
    { id: 2268, name: 'Vũng Tàu II', psmslName: 'VUNG TAU II', lat: 10.34, lng: 107.072, region: 'Đông Nam Bộ', raw: '2008:6956:N:000 2009:6943:N:000 2010:6946:Y:000 2011:6980:N:000 2012:6968:N:000 2013:6994:N:000 2014:6957:N:000 2015:6929:N:000 2016:6956:N:000 2017:7006:N:000 2018:6968:N:000 2019:6972:N:000 2020:-99999:N:000 2021:6990:N:000 2022:7044:N:000 2023:7000:N:000 2024:7006:N:000' }
];

const tideSeriesResults = new Map();

function haversineKm(a, b) {
    const R = 6371.0088;
    const toRad = value => value * Math.PI / 180;
    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
}

function parsePsmsl(station) {
    return station.raw.split(' ').map(item => {
        const [year, value, missingDays] = item.split(':');
        return { year: Number(year), value: Number(value), flagged: missingDays === 'Y' };
    });
}

function renderTideStationList() {
    const list = document.getElementById('tide-station-list');
    if (!list) return;
    list.replaceChildren();
    PSMSL_STATIONS.forEach(station => {
        const rows = parsePsmsl(station).filter(row => row.value > -99999);
        const card = document.createElement('article');
        card.className = 'tide-station-card';
        const head = document.createElement('div');
        head.className = 'tide-station-head';
        const name = document.createElement('strong');
        name.textContent = `${station.name} · PSMSL ${station.id}`;
        const region = document.createElement('span');
        region.textContent = station.region;
        head.append(name, region);
        const meta = document.createElement('p');
        meta.textContent = `${rows[0].year}–${rows[rows.length - 1].year} · ${rows.length} năm có số liệu · ${station.lat.toFixed(3)}°N, ${station.lng.toFixed(3)}°E`;
        const actions = document.createElement('div');
        actions.className = 'workspace-button-row';
        const series = document.createElement('button');
        series.type = 'button';
        series.className = 'environment-small-btn is-primary';
        series.textContent = 'Phân tích mực nước theo năm';
        series.addEventListener('click', () => window.loadTideSeries(station.id));
        const zoom = document.createElement('button');
        zoom.type = 'button';
        zoom.className = 'environment-small-btn';
        zoom.textContent = 'Phóng tới';
        zoom.addEventListener('click', () => map.flyTo([station.lat, station.lng], 11));
        actions.append(series, zoom);
        card.append(head, meta, actions);
        list.appendChild(card);
    });
}

window.loadTideStations = function() {
    removeEnvironmentalSourceLayers('psmsl');
    const features = PSMSL_STATIONS.map(station => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [station.lng, station.lat] },
        properties: {
            'Trạm': station.name,
            'Mã PSMSL': station.id,
            'Vùng': station.region,
            'Dữ liệu': 'Mực nước trung bình năm, mốc RLR của PSMSL',
            'Mốc cao độ': 'RLR (mốc tham chiếu ổn định của PSMSL), không phải VN-2000'
        }
    }));
    const config = {
        id: ++environmentalOverlayId,
        name: 'PSMSL · Trạm triều Việt Nam (trung bình năm)',
        category: 'tide',
        type: 'geojson',
        source: 'psmsl',
        sourceUrl: 'https://psmsl.org/data/obtaining/',
        date: '',
        period: 'Chuỗi năm 1957–2024 (tùy trạm)',
        opacity: 95,
        visible: true,
        errors: 0,
        featureCount: features.length,
        featureLabel: 'trạm',
        temporalEnabled: false,
        blendMode: 'normal',
        verticalDatum: 'RLR (PSMSL)',
        crs: 'EPSG:4326',
        layer: null
    };
    configureEnvironmentalPane(config);
    config.sourceData = { type: 'FeatureCollection', features };
    config.layer = makeEnvironmentalGeoJsonLayer(config.sourceData, 'tide', null, config.paneName);
    config.layer.eachLayer(featureLayer => {
        const stationId = featureLayer.feature?.properties?.['Mã PSMSL'];
        const content = featureLayer.getPopup()?.getContent();
        if (content instanceof HTMLElement && stationId) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'environment-small-btn is-primary';
            button.textContent = 'Phân tích mực nước theo năm';
            button.addEventListener('click', () => {
                window.switchMainTab('monitor');
                window.loadTideSeries(stationId);
            });
            content.appendChild(button);
        }
    });
    config.bounds = config.layer.getBounds();
    registerEnvironmentalLayer(config);
    setEnvironmentalStatus(`Đã hiện ${features.length} trạm PSMSL tại Việt Nam. Bấm trạm để phân tích mực nước trung bình năm.`);
};
window.loadUhslcStations = window.loadTideStations;

function linearRegression(points) {
    const n = points.length;
    if (n < 3) return null;
    const meanX = points.reduce((sum, p) => sum + p.x, 0) / n;
    const meanY = points.reduce((sum, p) => sum + p.y, 0) / n;
    const sxx = points.reduce((sum, p) => sum + (p.x - meanX) ** 2, 0);
    const sxy = points.reduce((sum, p) => sum + (p.x - meanX) * (p.y - meanY), 0);
    if (sxx === 0) return null;
    const slope = sxy / sxx;
    const intercept = meanY - slope * meanX;
    const residualSs = points.reduce((sum, p) => sum + (p.y - (intercept + slope * p.x)) ** 2, 0);
    const standardError = Math.sqrt(residualSs / (n - 2) / sxx);
    return { slope, intercept, standardError, n };
}

function summarizePsmsl(station) {
    const rows = parsePsmsl(station).filter(row => row.value > -99999);
    const years = rows.map(row => ({ year: row.year, mean: row.value, complete: !row.flagged }));
    const complete = years.filter(item => item.complete);
    const regression = linearRegression(complete.map(item => ({ x: item.year, y: item.mean })));
    const regressionRecent = linearRegression(complete.filter(item => item.year >= 2000).map(item => ({ x: item.year, y: item.mean })));
    const phases = MONITOR_PHASES.map(phase => {
        const inPhase = complete.filter(item => item.year >= phase.start && item.year <= phase.end);
        return { ...phase, count: inPhase.length, mean: inPhase.length ? inPhase.reduce((sum, item) => sum + item.mean, 0) / inPhase.length : null };
    });
    return { years, complete, regression, regressionRecent, phases, first: String(rows[0].year), last: String(rows[rows.length - 1].year) };
}

function svgElement(tag, attributes = {}) {
    const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, String(value)));
    return element;
}

function renderSeaLevelChart(summary) {
    const width = 340;
    const height = 170;
    const pad = { left: 38, right: 8, top: 10, bottom: 22 };
    const svg = svgElement('svg', { viewBox: `0 0 ${width} ${height}`, class: 'tide-chart', role: 'img', 'aria-label': 'Mực nước trung bình năm' });
    const items = summary.years;
    if (!items.length) return svg;
    const minYear = items[0].year;
    const maxYear = items[items.length - 1].year;
    const values = items.map(item => item.mean);
    const minValue = Math.min(...values);
    const maxValue = Math.max(...values);
    const yPad = Math.max(10, (maxValue - minValue) * 0.08);
    const x = year => pad.left + ((year - minYear) / Math.max(1, maxYear - minYear)) * (width - pad.left - pad.right);
    const y = value => pad.top + (1 - (value - (minValue - yPad)) / ((maxValue + yPad) - (minValue - yPad))) * (height - pad.top - pad.bottom);
    MONITOR_PHASES.forEach(phase => {
        const start = Math.max(phase.start, minYear);
        const end = Math.min(phase.end, maxYear);
        if (start > end) return;
        svg.appendChild(svgElement('rect', { x: x(start - 0.5), y: pad.top, width: Math.max(1, x(end + 0.5) - x(start - 0.5)), height: height - pad.top - pad.bottom, class: `tide-phase ${phase.className}` }));
    });
    [minValue, (minValue + maxValue) / 2, maxValue].forEach(value => {
        svg.appendChild(svgElement('line', { x1: pad.left, x2: width - pad.right, y1: y(value), y2: y(value), class: 'tide-grid' }));
        const label = svgElement('text', { x: pad.left - 4, y: y(value) + 3, class: 'tide-axis', 'text-anchor': 'end' });
        label.textContent = `${Math.round(value)}`;
        svg.appendChild(label);
    });
    [minYear, Math.round((minYear + maxYear) / 2), maxYear].forEach(year => {
        const label = svgElement('text', { x: x(year), y: height - 6, class: 'tide-axis', 'text-anchor': 'middle' });
        label.textContent = String(year);
        svg.appendChild(label);
    });
    const regression = summary.regression;
    if (regression && summary.complete.length) {
        const firstComplete = summary.complete[0].year;
        const lastComplete = summary.complete[summary.complete.length - 1].year;
        svg.appendChild(svgElement('line', { x1: x(firstComplete), x2: x(lastComplete), y1: y(regression.intercept + regression.slope * firstComplete), y2: y(regression.intercept + regression.slope * lastComplete), class: 'tide-trend' }));
    }
    items.forEach(item => {
        const dot = svgElement('circle', { cx: x(item.year), cy: y(item.mean), r: 2.6, class: item.complete ? 'tide-point' : 'tide-point is-incomplete' });
        const title = svgElement('title');
        title.textContent = `${item.year}: ${item.mean.toFixed(0)} mm${item.complete ? '' : ' (PSMSL gắn cờ thiếu ngày, không dùng tính xu hướng)'}`;
        dot.appendChild(title);
        svg.appendChild(dot);
    });
    return svg;
}

window.loadTideSeries = function(stationId) {
    const station = PSMSL_STATIONS.find(item => item.id === Number(stationId));
    if (!station) return;
    const summary = summarizePsmsl(station);
    tideSeriesResults.set(station.id, { station, summary, fetchedAt: new Date().toISOString() });
    renderTideSeries(station, summary);
    renderPurposeConclusions();
};
window.loadUhslcSeries = window.loadTideSeries;

function renderTideSeries(station, summary) {
    const panel = document.getElementById('tide-series-panel');
    if (!panel) return;
    panel.replaceChildren();
    const title = document.createElement('h4');
    title.className = 'tide-series-title';
    title.textContent = `${station.name} · mực nước trung bình năm (mm, mốc RLR của PSMSL)`;
    panel.append(title, renderSeaLevelChart(summary));
    const facts = document.createElement('dl');
    facts.className = 'monitor-facts';
    const add = (label, value) => {
        const dt = document.createElement('dt');
        dt.textContent = label;
        const dd = document.createElement('dd');
        dd.textContent = value;
        facts.append(dt, dd);
    };
    add('Chuỗi dữ liệu', `${summary.first} → ${summary.last}`);
    add('Năm dùng tính xu hướng', `${summary.complete.length}/${summary.years.length} năm (bỏ năm PSMSL gắn cờ thiếu ngày)`);
    const formatTrend = regression => regression
        ? `${regression.slope.toFixed(2)} ± ${(1.96 * regression.standardError).toFixed(2)} mm/năm (n = ${regression.n})`
        : 'Chưa đủ năm';
    add('Xu hướng toàn chuỗi', formatTrend(summary.regression));
    add('Xu hướng từ 2000', formatTrend(summary.regressionRecent));
    summary.phases.forEach(phase => add(`TB giai đoạn ${phase.label}`, phase.mean === null ? 'Không có năm dữ liệu' : `${phase.mean.toFixed(0)} mm (${phase.count} năm)`));
    const p1 = summary.phases[0];
    const p2 = summary.phases[1];
    if (p1.mean !== null && p2.mean !== null) add('Chênh 2010s − 2000s', `${(p2.mean - p1.mean).toFixed(0)} mm`);
    panel.appendChild(facts);
    const method = document.createElement('p');
    method.className = 'monitor-method';
    method.textContent = 'Nguồn: PSMSL, chuỗi trung bình năm RLR (Holgate et al., 2013; truy xuất 13/10/2026). Hồi quy tuyến tính bình phương tối thiểu; ±1,96·SE giả định sai số độc lập nên khoảng thật rộng hơn. Mực nước tương đối gồm cả lún/nâng mặt đất tại trạm, không bằng tốc độ dâng nước biển tuyệt đối. Giá trị RLR ≈ 7.000 mm là quy ước của PSMSL, chỉ dùng để so sánh trong cùng một trạm.';
    panel.appendChild(method);
}

async function fetchMarineSeaLevel(latlng) {
    const params = new URLSearchParams({
        latitude: latlng.lat.toFixed(4),
        longitude: latlng.lng.toFixed(4),
        hourly: 'sea_level_height_msl,wave_height,sea_surface_temperature',
        past_days: '1',
        forecast_days: '2',
        timezone: 'Asia/Bangkok'
    });
    const response = await fetch(`https://marine-api.open-meteo.com/v1/marine?${params}`);
    if (!response.ok) throw new Error(`Open-Meteo Marine HTTP ${response.status}`);
    return response.json();
}

async function fetchAirQuality(latlng) {
    const params = new URLSearchParams({
        latitude: latlng.lat.toFixed(4),
        longitude: latlng.lng.toFixed(4),
        current: 'pm2_5,pm10,aerosol_optical_depth,us_aqi'
    });
    const response = await fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?${params}`);
    if (!response.ok) throw new Error(`Open-Meteo Air Quality HTTP ${response.status}`);
    return response.json();
}

function usAqiCategory(value) {
    if (!Number.isFinite(value)) return '';
    if (value <= 50) return 'Tốt';
    if (value <= 100) return 'Trung bình';
    if (value <= 150) return 'Kém với nhóm nhạy cảm';
    if (value <= 200) return 'Kém';
    if (value <= 300) return 'Rất kém';
    return 'Nguy hại';
}

function seriesStats(values) {
    const finite = (values || []).map(Number).filter(Number.isFinite);
    if (!finite.length) return null;
    return { min: Math.min(...finite), max: Math.max(...finite), count: finite.length };
}

/* ---------- Vertical datum ---------- */
const DATUM_REFERENCE = [
    ['VN-2000 / Hòn Dấu', 'Hệ cao độ quốc gia Việt Nam, gốc tại trạm nghiệm triều Hòn Dấu (Hải Phòng). Dùng cho bản vẽ, khảo sát, thiết kế trong nước.'],
    ['MSL (mực nước biển trung bình)', 'Trung bình mực nước tại một trạm trong một thời kỳ. Khác nhau theo trạm và theo thời kỳ tính.'],
    ['EGM2008 (EPSG:3855)', 'Mô hình geoid toàn cầu. Cao độ Copernicus DEM (dùng ở thanh trạng thái) tham chiếu EGM2008.'],
    ['Ellipsoid WGS 84', 'Cao độ GNSS thô. h(ellipsoid) = H(geoid) + N, với N là độ cao geoid tại điểm.'],
    ['“0” trạm triều', 'Số 0 riêng của thước/cảm biến trạm. IOC và UHSLC công bố mực nước tương đối; muốn đổi sang VN-2000 cần hồ sơ dẫn mốc của trạm.']
];

function renderDatumTable() {
    const table = document.getElementById('datum-table');
    if (!table) return;
    table.replaceChildren();
    DATUM_REFERENCE.forEach(([name, description]) => {
        const row = document.createElement('div');
        row.className = 'datum-row';
        const title = document.createElement('strong');
        title.textContent = name;
        const text = document.createElement('p');
        text.textContent = description;
        row.append(title, text);
        table.appendChild(row);
    });
}

function syncDatumSelectors(sourceId) {
    const target = document.getElementById('datum-target');
    const legacy = document.getElementById('environment-datum');
    if (!target || !legacy) return;
    if (sourceId === 'datum-target') legacy.value = target.value;
    else target.value = legacy.value;
    updateMapStatus();
    if (statusBarState.elevation) showStatusElevation(statusBarState.elevation.value);
    renderDatumConversion();
}

function renderDatumConversion() {
    const box = document.getElementById('datum-conversion');
    if (!box) return;
    box.replaceChildren();
    const offset = getDatumOffset();
    const target = getTargetDatum();
    const formula = document.createElement('code');
    formula.className = 'formula-block';
    formula.textContent = `H(${target}) = H(EGM2008) + Δ`;
    const note = document.createElement('p');
    note.className = 'workspace-status';
    if (offset === null) {
        note.textContent = 'Chưa nhập Δ. Ứng dụng không tự có Δ vì giá trị này thay đổi theo vị trí và phải lấy từ mốc đo nối hoặc hồ sơ trạm.';
    } else if (statusBarState.elevation) {
        const value = statusBarState.elevation.value;
        note.textContent = `Điểm vừa chọn: ${value.toFixed(2)} m (EGM2008) + (${offset.toFixed(3)} m) = ${(value + offset).toFixed(2)} m (${target}). Δ do bạn nhập, ứng dụng không kiểm chứng.`;
    } else {
        note.textContent = `Δ = ${offset.toFixed(3)} m. Bấm một điểm trên bản đồ để áp dụng.`;
    }
    box.append(formula, note);
}

/* ---------- Purposes & conclusions ---------- */
const MONITOR_PURPOSES = [
    {
        key: 'mangrove', name: 'Rừng ngập mặn & thảm thực vật ven biển',
        layers: ['ndvi-monthly', 'landcover', 'jrc-change'], osm: 'mangrove', basemap: 'satellite',
        compare: 'So sánh NDVI cùng tháng mùa khô ở ba giai đoạn; đối chiếu lớp phủ IGBP đầu, giữa và cuối chuỗi.',
        checks: ['Thủy triều lúc chụp ảnh làm đổi diện tích phơi rừng/bãi.', 'Độ phân giải 500 m–1 km bỏ sót dải rừng hẹp; cần Sentinel-2/Landsat cho ranh giới.', 'Ao nuôi tôm có thể bị phân loại nhầm thành mặt nước hoặc đất ngập nước.']
    },
    {
        key: 'flood', name: 'Ngập lụt, triều & nước biển dâng',
        layers: ['flood', 'jrc-occurrence', 'precip', 'gebco'], tide: true,
        compare: 'Đặt ảnh ngập 1 ngày cạnh mưa IMERG cùng ngày; so tần suất mặt nước JRC với vùng thấp (cao độ DSM).',
        checks: ['Cao độ phải cùng datum trước khi so với mực nước triều.', 'DSM gồm cây/nhà nên đánh giá cao mặt đất ở đô thị và rừng.', 'Ngập vệ tinh bỏ sót dưới mây, đúng lúc mưa lớn.']
    },
    {
        key: 'marine', name: 'Hệ sinh thái biển & chất lượng nước',
        layers: ['sst', 'chlorophyll', 'gebco'], gbif: true,
        compare: 'So SST và diệp lục mùa nước trồi (tháng 6–8) giữa các năm để nhận diện năm bất thường.',
        checks: ['Diệp lục ven bờ nước đục dễ sai.', 'GBIF phản ánh nỗ lực khảo sát, không phải mật độ loài.', 'SST L4 là sản phẩm nội suy.']
    },
    {
        key: 'coastal-design', name: 'Thiết kế / quy hoạch công trình ven biển',
        layers: ['gebco', 'jrc-change', 'landcover'], tide: true, point: true,
        compare: 'Dùng xu hướng mực nước trạm gần nhất và cao độ điểm để khoanh vùng cần khảo sát chi tiết.',
        checks: ['Không dùng GEBCO cho hàng hải/an toàn trên biển.', 'Mực nước thiết kế phải lấy từ số liệu trạm đã dẫn mốc VN-2000, không lấy từ mô hình.', 'Kết quả ở đây là sàng lọc, không thay khảo sát địa hình, địa chất.']
    },
    {
        key: 'urban', name: 'Đô thị hóa & mật độ dân số',
        layers: ['population', 'landcover', 'lst-monthly'],
        compare: 'So GPW 2000 và 2020 với lớp phủ đô thị IGBP và LST tháng mùa nóng.',
        checks: ['GPW là mô hình phân bổ theo đơn vị hành chính.', 'LST là nhiệt bề mặt, không phải nhiệt không khí.']
    },
    {
        key: 'air', name: 'Không khí, nhiệt & cháy',
        layers: ['aod', 'lst-monthly', 'fires-viirs'], point: true,
        compare: 'Đối chiếu AOD với điểm nóng VIIRS cùng ngày để tách khói cháy khỏi ô nhiễm nền.',
        checks: ['AOD không đổi trực tiếp sang PM2.5 mặt đất.', 'Chất lượng không khí tại điểm là mô hình CAMS ~45 km.']
    }
];

window.loadPurposeStack = async function() {
    const purpose = MONITOR_PURPOSES.find(item => item.key === document.getElementById('monitor-purpose')?.value);
    if (!purpose) return;
    const status = document.getElementById('monitor-stack-status');
    if (status) status.textContent = 'Đang nạp bộ lớp…';
    if (purpose.basemap) toggleLayer(purpose.basemap);
    for (const key of purpose.layers) {
        const existing = environmentalOverlays.find(config => config.catalogKey === key);
        if (existing) {
            if (!existing.visible) window.LayerManager.toggle(existing.id, true);
            continue;
        }
        await window.addCatalogLayer(key, { keepOthers: true });
    }
    if (purpose.tide && !environmentalOverlays.some(config => config.source === 'psmsl')) window.loadTideStations();
    window.zoomToEnvironmentRegion();
    if (status) status.textContent = `Đã nạp ${purpose.layers.length} lớp đề xuất${purpose.tide ? ' và trạm triều PSMSL' : ''}.`;
    renderPurposeConclusions();
};

function renderPurposeStack(purpose) {
    const container = document.getElementById('monitor-purpose-stack');
    if (!container || !purpose) return;
    container.replaceChildren();
    purpose.layers.forEach(key => {
        const entry = environmentalCatalogByKey[key];
        const loaded = environmentalOverlays.find(config => config.catalogKey === key);
        const chip = document.createElement('span');
        chip.className = `stack-chip${loaded ? (loaded.visible ? ' is-on' : ' is-off') : ''}`;
        chip.style.setProperty('--cat-color', environmentalColors[entry.category]);
        chip.textContent = `${loaded?.visible ? '✓ ' : ''}${entry.name}`;
        container.appendChild(chip);
    });
}

function conclusionBlock(title, items, className) {
    const block = document.createElement('section');
    block.className = `conclusion-block ${className}`;
    const heading = document.createElement('h4');
    heading.textContent = title;
    const list = document.createElement('ul');
    items.forEach(text => {
        const li = document.createElement('li');
        li.textContent = text;
        list.appendChild(li);
    });
    block.append(heading, list);
    return block;
}

function phaseAvailabilityTable(layers) {
    const table = document.createElement('table');
    table.className = 'phase-table';
    const head = document.createElement('tr');
    ['Lớp', ...MONITOR_PHASES.map(phase => phase.label)].forEach((text, index) => {
        const th = document.createElement('th');
        th.textContent = text;
        if (index) th.className = MONITOR_PHASES[index - 1].className;
        head.appendChild(th);
    });
    table.appendChild(head);
    layers.forEach(config => {
        const years = coverageYearSet(config);
        const row = document.createElement('tr');
        const name = document.createElement('td');
        name.textContent = config.name;
        row.appendChild(name);
        MONITOR_PHASES.forEach(phase => {
            const cell = document.createElement('td');
            const total = phase.end - phase.start + 1;
            const covered = years ? [...years].filter(year => year >= phase.start && year <= phase.end).length : 0;
            cell.textContent = !years ? '?' : covered === 0 ? '—' : covered === total ? '●' : `${covered}/${total}`;
            cell.title = years ? `${covered}/${total} năm có dữ liệu` : 'Chưa biết độ phủ';
            row.appendChild(cell);
        });
        table.appendChild(row);
    });
    return table;
}

function suggestComparisonYears(years) {
    const sorted = [...years].sort((a, b) => a - b);
    if (!sorted.length) return [];
    const picks = MONITOR_PHASES.map(phase => {
        const inPhase = sorted.filter(year => year >= phase.start && year <= phase.end);
        return inPhase.length ? inPhase[Math.floor(inPhase.length / 2)] : null;
    }).filter(Boolean);
    return picks.length >= 2 ? picks : [sorted[0], sorted[sorted.length - 1]].filter((year, index, list) => list.indexOf(year) === index);
}

let lastPointReport = null;
const osmThemeResults = new Map();
let gbifYearResult = null;

function renderPurposeConclusions() {
    const container = document.getElementById('monitor-conclusions');
    const select = document.getElementById('monitor-purpose');
    if (!container || !select) return;
    const purpose = MONITOR_PURPOSES.find(item => item.key === select.value) || MONITOR_PURPOSES[0];
    renderPurposeStack(purpose);
    container.replaceChildren();

    const visible = environmentalOverlays.filter(config => config.role !== 'basemap');
    const temporal = visible.filter(config => config.temporalEnabled && coverageYearSet(config));
    const computed = [];
    const screening = [];

    const missing = purpose.layers.filter(key => !visible.some(config => config.catalogKey === key));
    if (missing.length) {
        screening.push(`Còn thiếu ${missing.length}/${purpose.layers.length} lớp đề xuất: ${missing.map(key => environmentalCatalogByKey[key].name).join('; ')}.`);
    } else {
        screening.push(`Đã nạp đủ ${purpose.layers.length} lớp đề xuất (bật/tắt từng lớp ở tab Lớp dữ liệu).`);
    }

    const common = commonCoverageYears();
    if (common.layerCount >= 2) {
        if (common.years.size) {
            const picks = suggestComparisonYears(common.years);
            computed.push(`${common.layerCount} lớp thời gian đang bật cùng có dữ liệu ở các năm: ${compressYears(common.years)} (${common.years.size} năm).`);
            if (picks.length >= 2) computed.push(`Năm đề xuất để so sánh, mỗi giai đoạn một năm trong vùng chung: ${picks.join(' · ')}.`);
        } else {
            computed.push(`${common.layerCount} lớp thời gian đang bật không có năm chung. Hãy so sánh từng lớp riêng hoặc tắt lớp có chuỗi ngắn.`);
        }
    } else if (temporal.length === 1) {
        const years = coverageYearSet(temporal[0]);
        computed.push(`“${temporal[0].name}” có dữ liệu ở ${years.size} năm (${compressYears(years)}). Năm đề xuất: ${suggestComparisonYears(years).join(' · ')}.`);
    }
    const snapped = visible.filter(config => config.coverageState && !config.coverageState.inCoverage);
    if (snapped.length) {
        screening.push(`${snapped.length} lớp đang hiển thị năm khác năm đã chọn vì ngoài độ phủ: ${snapped.map(config => `${config.name} (${config.coverageState.requested.slice(0, 4)} → ${config.coverageState.applied.slice(0, 4)})`).join('; ')}.`);
    }

    tideSeriesResults.forEach(({ station, summary }) => {
        if (summary.regressionRecent) {
            const r = summary.regressionRecent;
            computed.push(`Trạm ${station.name}: mực nước tương đối đổi ${r.slope.toFixed(2)} ± ${(1.96 * r.standardError).toFixed(2)} mm/năm từ 2000 (${r.n} năm đủ dữ liệu, ${summary.first} → ${summary.last}).`);
        }
        const p1 = summary.phases[0];
        const p3 = summary.phases[2];
        if (p1.mean !== null && p3.mean !== null) computed.push(`Trạm ${station.name}: trung bình giai đoạn ${p3.label} cao hơn ${p1.label} ${(p3.mean - p1.mean).toFixed(0)} mm (theo “0” trạm).`);
    });

    if (lastPointReport) {
        const r = lastPointReport;
        const where = `${r.latlng.lat.toFixed(4)}, ${r.latlng.lng.toFixed(4)}`;
        if (Number.isFinite(r.elevation)) {
            const threshold = Number(document.getElementById('monitor-lowland-threshold')?.value) || 5;
            computed.push(`Điểm ${where}: cao độ DSM ${r.elevation.toFixed(1)} m (EGM2008) ${r.elevation < threshold ? `thấp hơn ngưỡng ${threshold} m → ưu tiên kiểm tra ngập/triều` : `cao hơn ngưỡng ${threshold} m`}.`);
        }
        if (r.marine) computed.push(`Mực nước mô hình gần điểm dao động ${r.marine.min.toFixed(2)} → ${r.marine.max.toFixed(2)} m (MSL) trong ${r.marine.count} giờ; biên độ ${(r.marine.max - r.marine.min).toFixed(2)} m.`);
        if (r.nearestStation) computed.push(`Trạm triều có số liệu gần nhất: ${r.nearestStation.name}, cách ${r.nearestStation.distance.toFixed(0)} km.`);
    }

    osmThemeResults.forEach(result => {
        computed.push(`OSM · ${result.label}: ${result.count} đối tượng, tổng ≈ ${result.areaHa.toLocaleString('vi-VN', { maximumFractionDigits: 0 })} ha trong khung nhìn đã tải (độ đầy đủ tùy cộng đồng vẽ bản đồ).`);
    });
    if (gbifYearResult) {
        const phaseTotals = MONITOR_PHASES.map(phase => `${phase.label}: ${gbifYearResult.counts.filter(item => item.year >= phase.start && item.year <= phase.end).reduce((sum, item) => sum + item.count, 0).toLocaleString('vi-VN')}`);
        computed.push(`GBIF ghi nhận theo giai đoạn (${gbifYearResult.regionLabel}): ${phaseTotals.join(' · ')}. Phản ánh nỗ lực ghi nhận, không phải mật độ loài.`);
    }

    const zoningLines = typeof zoningConclusionLines === 'function' ? zoningConclusionLines() : [];
    if (zoningLines.length) computed.push(...zoningLines);
    else screening.push('Chạy “Phân vùng môi trường” để có diện tích từng vùng và biết lớp nào quyết định kết quả.');
    screening.push(purpose.compare);
    if (purpose.osm && !osmThemeResults.has(purpose.osm)) screening.push('Có thể tải đối tượng OSM theo chủ đề trong khung nhìn để đo diện tích sơ bộ.');
    if (purpose.tide && !tideSeriesResults.size) screening.push('Chưa phân tích chuỗi trạm triều PSMSL; bấm “Phân tích mực nước theo năm” ở mục Trạm triều.');
    if (purpose.point && !lastPointReport) screening.push('Chưa có phân tích tại điểm; chọn điểm trên bản đồ để có cao độ, mực nước mô hình, không khí.');

    const intro = document.createElement('p');
    intro.className = 'monitor-purpose-title';
    intro.textContent = purpose.name;
    container.appendChild(intro);
    if (computed.length) container.appendChild(conclusionBlock('Kết luận có số liệu', computed, 'is-computed'));
    container.appendChild(conclusionBlock('Nhận định sàng lọc', screening, 'is-screening'));
    container.appendChild(conclusionBlock('Cần kiểm tra trước khi dùng', purpose.checks, 'is-checks'));
    if (temporal.length) {
        const caption = document.createElement('p');
        caption.className = 'phase-table-caption';
        caption.textContent = 'Độ phủ theo giai đoạn (● đủ mọi năm · số năm có dữ liệu / tổng · — không có)';
        container.append(caption, phaseAvailabilityTable(temporal));
    }
}
window.renderPurposeConclusions = renderPurposeConclusions;

/* ---------- Point analysis ---------- */
let pointAnalysisArmed = false;
let pointAnalysisMarker = null;

window.startPointAnalysis = function() {
    pointAnalysisArmed = !pointAnalysisArmed;
    const button = document.getElementById('monitor-point-btn');
    if (button) button.textContent = pointAnalysisArmed ? '✕ Hủy chọn điểm' : '📍 Chọn điểm phân tích';
    document.getElementById('map')?.classList.toggle('is-picking', pointAnalysisArmed);
};

function nearestTideStation(latlng) {
    const candidates = PSMSL_STATIONS.map(station => ({ name: `${station.name} (PSMSL)`, distance: haversineKm(latlng, station) }));
    environmentalOverlays.filter(config => config.source === 'ioc' && config.sourceData).forEach(config => {
        config.sourceData.features.forEach(feature => {
            const [lng, lat] = feature.geometry.coordinates;
            candidates.push({ name: `${feature.properties['Trạm']} (IOC)`, distance: haversineKm(latlng, { lat, lng }) });
        });
    });
    return candidates.sort((a, b) => a.distance - b.distance)[0] || null;
}

async function runPointAnalysis(latlng) {
    const reportBox = document.getElementById('monitor-point-report');
    if (!reportBox) return;
    if (pointAnalysisMarker) map.removeLayer(pointAnalysisMarker);
    pointAnalysisMarker = L.circleMarker(latlng, { radius: 9, color: '#0b3b4a', weight: 3, fillColor: '#f2a541', fillOpacity: 0.95 }).addTo(map);
    reportBox.replaceChildren();
    const loading = document.createElement('p');
    loading.className = 'workspace-status';
    loading.textContent = `Đang phân tích ${latlng.lat.toFixed(4)}, ${latlng.lng.toFixed(4)}…`;
    reportBox.appendChild(loading);
    const [elevation, marine, air] = await Promise.allSettled([fetchElevation(latlng), fetchMarineSeaLevel(latlng), fetchAirQuality(latlng)]);
    const report = { latlng, createdAt: new Date().toISOString() };
    const facts = document.createElement('dl');
    facts.className = 'monitor-facts';
    const add = (label, value, source) => {
        const dt = document.createElement('dt');
        dt.textContent = label;
        const dd = document.createElement('dd');
        dd.textContent = value;
        if (source) {
            const small = document.createElement('small');
            small.textContent = source;
            dd.appendChild(small);
        }
        facts.append(dt, dd);
    };
    add('Tọa độ (WGS 84)', `${latlng.lat.toFixed(5)}, ${latlng.lng.toFixed(5)}`);
    const vn = vn2000UtmFor(latlng);
    if (vn) add(`VN-2000 / UTM ${vn.zone}N`, `E ${vn.easting.toFixed(1)} · N ${vn.northing.toFixed(1)}`, `${vn.code}, proj4`);
    if (elevation.status === 'fulfilled') {
        report.elevation = elevation.value;
        statusBarState.elevation = { value: elevation.value, latlng };
        add('Cao độ DSM', describeElevation(elevation.value), 'Copernicus DEM GLO-90 qua Open-Meteo · EGM2008 · gồm cây/nhà');
        showStatusElevation(elevation.value);
    } else {
        add('Cao độ DSM', 'Không lấy được', elevation.reason?.message);
    }
    if (marine.status === 'fulfilled') {
        const level = seriesStats(marine.value?.hourly?.sea_level_height_msl);
        const waves = seriesStats(marine.value?.hourly?.wave_height);
        const sst = seriesStats(marine.value?.hourly?.sea_surface_temperature);
        if (level) {
            report.marine = level;
            add('Mực nước mô hình (MSL)', `${level.min.toFixed(2)} → ${level.max.toFixed(2)} m · biên độ ${(level.max - level.min).toFixed(2)} m`, `Open-Meteo Marine, ${level.count} giờ quanh hiện tại; mô hình ~8 km, kém tin cậy sát bờ`);
        } else {
            add('Mực nước mô hình', 'Điểm nằm ngoài lưới biển (đất liền hoặc quá sát bờ)', 'Open-Meteo Marine');
        }
        if (waves) add('Độ cao sóng', `${waves.min.toFixed(2)} → ${waves.max.toFixed(2)} m`, 'Open-Meteo Marine');
        if (sst) add('Nhiệt độ mặt nước', `${sst.min.toFixed(1)} → ${sst.max.toFixed(1)} °C`, 'Open-Meteo Marine');
    } else {
        add('Mực nước mô hình', 'Không lấy được', marine.reason?.message);
    }
    if (air.status === 'fulfilled' && air.value?.current) {
        const current = air.value.current;
        add('PM2.5 / PM10', `${current.pm2_5 ?? 'N/A'} / ${current.pm10 ?? 'N/A'} µg/m³`, `CAMS ~45 km qua Open-Meteo · ${current.time || ''}`);
        if (Number.isFinite(current.us_aqi)) add('US AQI', `${current.us_aqi} · ${usAqiCategory(current.us_aqi)}`, 'Thang phân loại US EPA');
        if (Number.isFinite(current.aerosol_optical_depth)) add('AOD', String(current.aerosol_optical_depth), 'CAMS');
    } else {
        add('Chất lượng không khí', 'Không lấy được', air.reason?.message);
    }
    const station = nearestTideStation(latlng);
    if (station) {
        report.nearestStation = station;
        add('Trạm triều gần nhất', `${station.name} · ${station.distance.toFixed(1)} km`, 'Khoảng cách đường tròn lớn');
    }
    const threshold = Number(document.getElementById('monitor-lowland-threshold')?.value) || 5;
    const flags = [];
    if (Number.isFinite(report.elevation)) {
        if (report.elevation < threshold) flags.push(`Cao độ DSM < ${threshold} m: ưu tiên kiểm tra ngập triều/nước dâng (ngưỡng do bạn đặt).`);
        if (report.elevation < 0) flags.push('Giá trị âm có thể là mặt nước, ao đầm hoặc sai số DSM.');
    }
    if (report.marine && report.marine.max - report.marine.min > 1.5) flags.push('Biên độ mực nước mô hình > 1,5 m trong cửa sổ 3 ngày: chú ý triều cường khi thi công/khảo sát.');
    lastPointReport = report;
    reportBox.replaceChildren(facts);
    if (flags.length) reportBox.appendChild(conclusionBlock('Cờ sàng lọc tại điểm', flags, 'is-screening'));
    renderDatumConversion();
    renderPurposeConclusions();
}

/* ---------- GBIF records by year ---------- */
window.loadGbifYearFacet = async function() {
    const chart = document.getElementById('gbif-year-chart');
    if (!chart) return;
    chart.textContent = 'Đang thống kê ghi nhận GBIF theo năm…';
    try {
        const { south, west, north, east } = getEnvironmentalRegion();
        const polygon = `POLYGON((${west} ${south},${east} ${south},${east} ${north},${west} ${north},${west} ${south}))`;
        const params = new URLSearchParams({
            country: 'VN', hasCoordinate: 'true', geometry: polygon, year: `2000,${MONITOR_CURRENT_YEAR}`,
            limit: '0', facet: 'year', facetLimit: '60'
        });
        const response = await fetch(`https://api.gbif.org/v1/occurrence/search?${params}`);
        if (!response.ok) throw new Error(`GBIF HTTP ${response.status}`);
        const data = await response.json();
        const facet = (data.facets || []).find(item => String(item.field).toUpperCase() === 'YEAR');
        const counts = (facet?.counts || []).map(item => ({ year: Number(item.name), count: Number(item.count) }))
            .filter(item => Number.isFinite(item.year) && Number.isFinite(item.count))
            .sort((a, b) => a.year - b.year);
        const regionLabel = document.getElementById('environment-region')?.selectedOptions[0]?.textContent || 'vùng chọn';
        gbifYearResult = { counts, total: data.count, regionLabel };
        chart.replaceChildren(renderYearBars(counts));
        const note = document.createElement('p');
        note.className = 'monitor-method';
        note.textContent = `${Number(data.count).toLocaleString('vi-VN')} ghi nhận có tọa độ trong ${regionLabel}, 2000–${MONITOR_CURRENT_YEAR}. Số lượng phụ thuộc nỗ lực khảo sát và chia sẻ dữ liệu; không phải xu hướng quần thể.`;
        chart.appendChild(note);
        renderPurposeConclusions();
    } catch (error) {
        chart.textContent = `Không thống kê được GBIF: ${error.message || error}`;
    }
};

function renderYearBars(counts) {
    const width = 340;
    const height = 120;
    const svg = svgElement('svg', { viewBox: `0 0 ${width} ${height}`, class: 'year-bars', role: 'img', 'aria-label': 'Số ghi nhận theo năm' });
    if (!counts.length) return svg;
    const max = Math.max(...counts.map(item => item.count));
    const first = 2000;
    const last = MONITOR_CURRENT_YEAR;
    const barWidth = (width - 16) / (last - first + 1);
    counts.forEach(item => {
        const h = (item.count / max) * (height - 26);
        const phase = phaseForYear(item.year);
        const rect = svgElement('rect', {
            x: 8 + (item.year - first) * barWidth, y: height - 18 - h, width: Math.max(1, barWidth - 1.5), height: h,
            class: `year-bar ${phase?.className || ''}`
        });
        const title = svgElement('title');
        title.textContent = `${item.year}: ${item.count.toLocaleString('vi-VN')} ghi nhận`;
        rect.appendChild(title);
        svg.appendChild(rect);
    });
    [first, 2010, 2020, last].forEach(year => {
        const label = svgElement('text', { x: 8 + (year - first + 0.5) * barWidth, y: height - 5, class: 'tide-axis', 'text-anchor': 'middle' });
        label.textContent = String(year);
        svg.appendChild(label);
    });
    return svg;
}

/* ---------- OSM thematic layers (Overpass) ---------- */
const OSM_THEMES = {
    mangrove: { label: 'Rừng ngập mặn', filter: '["wetland"="mangrove"]', category: 'ecosystem' },
    aquaculture: { label: 'Nuôi trồng thủy sản', filter: '["landuse"="aquaculture"]', category: 'water' },
    salt: { label: 'Ruộng muối', filter: '["landuse"="salt_pond"]', category: 'landcover' },
    wetland: { label: 'Đất ngập nước (mọi loại)', filter: '["natural"="wetland"]', category: 'ecosystem' },
    protected: { label: 'Khu bảo tồn / bảo vệ', filter: '["boundary"="protected_area"]', category: 'ecosystem' }
};

function ringAreaSquareMeters(ring) {
    const R = 6378137;
    let total = 0;
    for (let i = 0; i < ring.length - 1; i += 1) {
        const [lng1, lat1] = ring[i];
        const [lng2, lat2] = ring[i + 1];
        total += (lng2 - lng1) * Math.PI / 180 * (2 + Math.sin(lat1 * Math.PI / 180) + Math.sin(lat2 * Math.PI / 180));
    }
    return Math.abs(total * R * R / 2);
}

function samePoint(a, b) {
    return a && b && Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
}

function assembleRings(lines) {
    const pending = lines.map(line => line.slice());
    const rings = [];
    let open = 0;
    while (pending.length) {
        let ring = pending.shift();
        let extended = true;
        while (!samePoint(ring[0], ring[ring.length - 1]) && extended) {
            extended = false;
            for (let index = 0; index < pending.length; index += 1) {
                const candidate = pending[index];
                if (samePoint(ring[ring.length - 1], candidate[0])) ring = ring.concat(candidate.slice(1));
                else if (samePoint(ring[ring.length - 1], candidate[candidate.length - 1])) ring = ring.concat(candidate.slice(0, -1).reverse());
                else continue;
                pending.splice(index, 1);
                extended = true;
                break;
            }
        }
        if (ring.length >= 4 && samePoint(ring[0], ring[ring.length - 1])) rings.push(ring);
        else open += 1;
    }
    return { rings, open };
}

function overpassToGeoJson(elements) {
    const features = [];
    let skipped = 0;
    elements.forEach(element => {
        const name = element.tags?.name || element.tags?.['name:vi'] || '';
        if (element.type === 'way' && Array.isArray(element.geometry)) {
            const ring = element.geometry.map(point => [point.lon, point.lat]);
            if (ring.length >= 4 && samePoint(ring[0], ring[ring.length - 1])) {
                features.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] }, properties: { 'Tên': name, 'OSM': `way/${element.id}` } });
            } else skipped += 1;
        } else if (element.type === 'relation' && Array.isArray(element.members)) {
            const outer = element.members.filter(member => member.role !== 'inner' && Array.isArray(member.geometry))
                .map(member => member.geometry.map(point => [point.lon, point.lat]));
            const { rings, open } = assembleRings(outer);
            skipped += open;
            if (rings.length) {
                features.push({ type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: rings.map(ring => [ring]) }, properties: { 'Tên': name, 'OSM': `relation/${element.id}` } });
            }
        }
    });
    return { features, skipped };
}

function featureAreaSquareMeters(feature) {
    const polygons = feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates;
    return polygons.reduce((sum, polygon) => sum + ringAreaSquareMeters(polygon[0]), 0);
}

window.loadOsmTheme = async function() {
    const themeKey = document.getElementById('osm-theme')?.value;
    const theme = OSM_THEMES[themeKey];
    const status = document.getElementById('osm-theme-status');
    const say = (text, isError = false) => {
        if (!status) return;
        status.textContent = text;
        status.classList.toggle('is-error', isError);
    };
    if (!theme) return;
    if (map.getZoom() < 9) {
        say('Phóng tới mức zoom ≥ 9 trước khi tải để giới hạn khối lượng truy vấn Overpass.', true);
        return;
    }
    const bounds = map.getBounds();
    const bbox = [bounds.getSouth(), bounds.getWest(), bounds.getNorth(), bounds.getEast()].map(value => value.toFixed(5)).join(',');
    const query = `[out:json][timeout:25];(way${theme.filter}(${bbox});relation${theme.filter}(${bbox}););out geom;`;
    say(`Đang tải ${theme.label} từ OpenStreetMap (Overpass)…`);
    try {
        const { data, endpoint } = await overpassQuery(query);
        const { features, skipped } = overpassToGeoJson(data.elements || []);
        const source = `osm-${themeKey}`;
        removeEnvironmentalSourceLayers(source);
        if (!features.length) {
            renderEnvironmentalOverlays();
            say(`Không có đối tượng “${theme.label}” dạng vùng trong khung nhìn.${skipped ? ` Bỏ qua ${skipped} đường không khép kín.` : ''}`);
            return;
        }
        const areaHa = features.reduce((sum, feature) => sum + featureAreaSquareMeters(feature), 0) / 10000;
        const config = {
            id: ++environmentalOverlayId,
            name: `OSM · ${theme.label}`,
            category: theme.category,
            type: 'geojson',
            source,
            sourceUrl: 'https://www.openstreetmap.org/copyright',
            date: '',
            period: `OSM hiện hành · tải ${new Date().toLocaleDateString('vi-VN')}`,
            opacity: 80,
            visible: true,
            errors: 0,
            featureCount: features.length,
            featureLabel: 'vùng',
            temporalEnabled: false,
            blendMode: 'normal',
            verticalDatum: 'Không áp dụng',
            crs: 'EPSG:4326',
            layer: null
        };
        configureEnvironmentalPane(config);
        config.sourceData = { type: 'FeatureCollection', features };
        config.layer = makeEnvironmentalGeoJsonLayer(config.sourceData, theme.category, null, config.paneName);
        config.bounds = config.layer.getBounds();
        registerEnvironmentalLayer(config);
        osmThemeResults.set(themeKey, { label: theme.label, count: features.length, areaHa });
        say(`[${new URL(endpoint).host}] ${features.length} vùng “${theme.label}”, tổng ≈ ${areaHa.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} ha (diện tích cầu, tính cả phần vượt khung nhìn; không trừ lỗ bên trong).${skipped ? ` Bỏ qua ${skipped} đường/vòng không khép kín.` : ''} © OpenStreetMap contributors.`);
        renderPurposeConclusions();
    } catch (error) {
        say(`Không tải được dữ liệu OSM: ${error.message || error}`, true);
    }
};

/* ---------- Suite refresh (called after each layer-list render) ---------- */
function refreshMonitoringSuite() {
    renderCoverageTimeline();
    updateTimeBadge();
    renderMapLegend();
    updateYearPairOptions();
    renderPurposeConclusions();
    scheduleStatusBarUpdate();
}

/* ---------- Init ---------- */
window.addEventListener('DOMContentLoaded', () => {
    renderEnvironmentalCatalog();
    renderTideStationList();
    renderDatumTable();

    const purposeSelect = document.getElementById('monitor-purpose');
    if (purposeSelect) {
        MONITOR_PURPOSES.forEach(purpose => {
            const option = document.createElement('option');
            option.value = purpose.key;
            option.textContent = purpose.name;
            purposeSelect.appendChild(option);
        });
        purposeSelect.addEventListener('change', renderPurposeConclusions);
    }
    document.getElementById('monitor-lowland-threshold')?.addEventListener('change', renderPurposeConclusions);
    document.getElementById('datum-target')?.addEventListener('change', () => syncDatumSelectors('datum-target'));
    document.getElementById('environment-datum')?.addEventListener('change', () => syncDatumSelectors('environment-datum'));
    document.getElementById('datum-offset')?.addEventListener('input', () => {
        if (statusBarState.elevation) showStatusElevation(statusBarState.elevation.value);
        renderDatumConversion();
    });
    const pairA = document.getElementById('year-pair-a');
    const pairB = document.getElementById('year-pair-b');
    if (pairA && pairB) {
        pairA.max = pairB.max = String(MONITOR_CURRENT_YEAR);
        pairB.value = String(MONITOR_CURRENT_YEAR - 1);
    }

    window.environmentalSyncYear = Number(document.getElementById('workspace-time-slider')?.value) || MONITOR_CURRENT_YEAR;
    if (typeof map !== 'undefined' && map) {
        map.on('mousemove', event => { statusBarState.latlng = event.latlng; scheduleStatusBarUpdate(); });
        map.on('zoomend moveend', scheduleStatusBarUpdate);
        map.on('click', event => {
            statusBarState.latlng = event.latlng;
            if (!isMeasuring && !currentDrawMode && !mapToolState.profile) requestStatusElevation(event.latlng);
            if (pointAnalysisArmed) {
                window.startPointAnalysis();
                window.switchMainTab('monitor');
                runPointAnalysis(event.latlng);
            }
        });
        map.on('layeradd', event => hookTileLoading(event.layer, L.stamp(event.layer)));
        map.eachLayer(layer => hookTileLoading(layer, L.stamp(layer)));
    }
    window.addEventListener('online', scheduleStatusBarUpdate);
    window.addEventListener('offline', scheduleStatusBarUpdate);
    renderDatumConversion();
    if (window.matchMedia('(max-width: 768px)').matches) document.getElementById('map-legend')?.classList.add('is-collapsed');
    refreshMonitoringSuite();
    setTimeout(prefetchCatalogCoverage, 1500);
});

/* NASA GIBS colormaps v1.3, read 2026-10-13 from https://gibs.earthdata.nasa.gov/colormaps/v1.3/
 * Categorical: "r,g,b||label;" in class order 1..17, 255. Continuous: "<rgb base36>:<lower bound>" in ascending order.
 * Verified in a browser: 100% of opaque pixels in sample WMTS tiles (Nam Trung Bộ, z6) matched these entries. */
const GIBS_COLORMAP_RAW = {
    igbp: '33,138,33||Evergreen Needleleaf Forests;49,204,49||Evergreen Broadleaf Forests;152,204,49||Deciduous Needleleaf Forests;150,250,150||Deciduous Broadleaf Forests;141,186,141||Mixed Forests;186,141,141||Closed Shrublands;245,222,179||Open Shrublands;218,235,157||Woody Savannas;255,213,0||Savannas;240,185,103||Grasslands;71,131,181||Permanent Wetlands;250,239,115||Croplands;255,0,0||Urban and Built-up Lands;153,147,86||Cropland/Natural Vegetation Mosaics;255,255,255||Permanent Snow and Ice;191,191,189||Barren;134,202,227||Water Bodies;100,100,100||Unclassified',
    gpw: '255,242,209|0.0|1.0;255,239,203|1.0|1.5;255,236,198|1.5|2.0;255,233,192|2.0|2.5;255,230,187|2.5|3.0;255,227,182|3.0|3.5;255,224,176|3.5|4.0;255,221,171|4.0|4.5;255,218,166|4.5|5.0;254,213,154|5.0|7.5;253,208,142|7.5|10.0;252,203,131|10.0|12.5;252,198,119|12.5|15.0;251,193,108|15.0|17.5;250,188,96|17.5|20.0;250,184,85|20.0|22.5;250,177,81|22.5|25.0;250,171,77|25.0|50.0;251,165,74|50.0|75.0;251,159,70|75.0|100.0;252,153,67|100.0|125.0;252,147,63|125.0|150.0;253,141,60|150.0|175.0;251,129,56|175.0|200.0;249,117,52|200.0|225.0;247,105,48|225.0|250.0;245,94,44|250.0|325.0;243,82,40|325.0|400.0;241,70,36|400.0|475.0;240,59,32|475.0|550.0;232,50,32|550.0|625.0;225,42,33|625.0|700.0;218,33,34|700.0|775.0;210,25,35|775.0|850.0;203,16,36|850.0|925.0;196,8,37|925.0|1000.0;189,0,38|1000.0|1000000.0',
    ndvi: '9ftnw:0.0001 9ftnx:0.0051 9czjb:0.0101 9czjc:0.0151 98qua:0.0201 98qub:0.0251 8un6g:0.0301 8un6h:0.0351 8t8t0:0.0401 8t8t1:0.0451 8rufm:0.0501 8rufn:0.0551 8nlqj:0.0601 8nlqk:0.0651 8yvgt:0.0701 8yvgu:0.0751 8t7et:0.0801 8t7eu:0.0851 8qdhd:0.0901 8qdhe:0.0951 8njcs:0.1001 8njct:0.1051 8f2yb:0.1101 8f2yc:0.1151 86mqz:0.1201 86mr0:0.1251 80za6:0.1301 80za7:0.1351 7txgl:0.1401 7txgm:0.1451 7inx2:0.1501 7inx3:0.1551 78syj:0.1601 78syk:0.1651 71qxh:0.1701 71qxi:0.1751 6w3gu:0.1801 6w3gv:0.1851 6w2o9:0.1901 6w2oa:0.1951 6xgn7:0.2001 6xgn8:0.2051 6w1h9:0.2101 6w1ha:0.2151 6w0vs:0.2201 6w0vt:0.2251 6qdmb:0.2301 6qdmc:0.2351 6m54e:0.2401 6m54f:0.2451 6ghuw:0.2501 6ghux:0.2551 6ausj:0.2601 6ausk:0.2651 657q6:0.2701 657q7:0.2751 60x95:0.2801 60x96:0.2851 5v70m:0.2901 5v70n:0.2951 7hiev:0.3001 7hiew:0.3076 6wcx4:0.3151 6wcx5:0.3226 6jp6z:0.3301 6jp70:0.3376 6fgal:0.3451 6fgam:0.3526 69sts:0.3601 69stt:0.3676 5vpy8:0.3751 5vpy9:0.3826 5lvdh:0.3901 5lvdi:0.3976 5am16:0.4051 5am17:0.4126 50rgl:0.4201 50rgm:0.4276 4pibk:0.4351 4pibl:0.4426 4bg1s:0.4501 4bg1t:0.4576 3xdkw:0.4651 3xdkx:0.4726 3nj0g:0.4801 3nj0h:0.4876 3don4:0.4951 3don5:0.5026 380lc:0.5101 380ld:0.5176 39eyo:0.5251 39eyp:0.5326 32dj4:0.5401 32dj5:0.5476 2txc0:0.5551 2txc1:0.5626 2mvwg:0.5701 2mvwh:0.5776 2fugw:0.5851 2fugx:0.5926 28t1c:0.6001 28t1d:0.6101 20cu8:0.6201 20cu9:0.6301 1tbeo:0.6401 1tbep:0.6501 1m9z4:0.6601 1m9z5:0.6701 1b0g0:0.6801 1b0g1:0.6901 15dkw:0.7001 15dkx:0.7101 zqww:0.7201 zqwx:0.7301 pvy8:0.7401 pvy9:0.7501 emf4:0.7601 emf5:0.7701 bsw0:0.7801 bsw1:0.7901 7klc:0.8001 7kld:0.8101 jr4:0.8201 jr5:0.8301 iyo:0.8401 iyp:0.8501 hs0:0.8601 hs1:0.8701 glc:0.8801 gld:0.8901 e80:0.9001 e81:0.9101 buo:0.9201 bup:0.9301 ao0:0.9401 ao1:0.9501 740:0.9601 741:0.9701 4qo:0.9801 4qp:0.9901',
    sst: '1oefu:-INF 1r7ks:0.00 1vfa7:0.15 1zmzm:0.30 22g4k:0.45 26ntz:0.60 2avjf:0.75 2gi0e:0.90 2kppu:1.05 2oxf9:1.20 2t54p:1.35 2xd19:1.50 31kqp:1.65 35sg5:1.80 3beq1:1.95 3fmfh:2.10 3juc1:2.25 3pglx:2.40 3tobd:2.55 3xw0t:2.70 43iht:2.85 47q7a:3.00 4dcoa:3.15 4hkdq:3.30 4lsa9:3.45 4olf7:3.60 4pzzp:3.75 4rek7:3.90 4pzzr:4.05 4olmf:4.20 4kdx1:4.35 4g67o:4.50 4byia:4.65 46cfk:4.80 40q5q:4.95 3tpbg:5.10 3o31l:5.25 3igyv:5.40 3cup1:5.55 35tur:5.70 307kx:5.85 2uli6:6.00 2oz8c:6.15 2jcyi:6.30 2dqoo:6.45 284eu:6.60 22ic4:6.75 1vhht:6.90 1pv7z:7.05 1k8y5:7.20 1g1fw:7.35 1btxn:7.50 190zv:7.65 16899:7.80 168ni:7.95 1691t:8.10 169g4:8.25 169uf:8.40 16a8q:8.55 17p7h:8.70 16b1c:8.85 16bmr:9.00 17qli:9.15 17qzt:9.30 17re4:9.45 17rzk:9.60 17sdv:9.75 17ss6:9.90 17t6h:10.05 17tks:10.20 17u67:10.35 17uki:10.50 199j9:10.65 199xk:10.80 19abv:10.95 19axa:11.10 19bbl:11.25 19bpw:11.40 19c47:11.55 1ara3:11.70 1aroe:11.85 1as9t:12.00 1asv8:12.15 1c813:12.30 1c8mi:12.45 1dnsd:12.60 1dods:12.75 1f3jn:12.90 1f4c6:13.05 1gji1:13.20 1gk3f:13.35 1hzge:13.50 1i01u:13.65 1jfet:13.80 1kuko:13.95 1kv63:14.10 1maj2:14.25 1mb4h:14.40 1nqac:14.55 1nqvr:14.70 1nrh6:14.85 1p6n1:15.00 1p7fk:15.15 1qmlf:15.30 1qn6u:15.45 1s2jt:15.60 1thpo:15.75 1tii7:15.90 1uxo2:16.05 1wd11:16.20 1wdf8:16.35 1uz1s:16.50 1tko8:16.65 1s63i:16.80 1pcr4:16.95 1mj7j:17.10 1jpgr:17.25 1gvx4:17.40 1e2dh:17.55 19ugh:17.70 171b1:17.85 12tzc:18.00 10185:18.15 11gdh:18.30 14ahj:18.45 19xjh:18.60 1idqe:18.75 1s8ht:18.90 26ark:19.05 2lrsw:19.20 2zu2o:19.35 3fb40:19.50 3ury8:19.65 4a8sg:19.80 4ppts:19.95 556v4:20.10 5knpc:20.25 604qo:20.40 6h05c:20.55 6wh6o:20.70 7by0w:20.85 7q0hs:21.00 85hc0:21.15 8kydc:21.30 8z0n4:21.45 9a9ds:21.60 9iosg:21.75 9pp8g:21.90 9vb40:22.05 9y3gg:22.20 9zh1c:22.35 9zfuo:22.50 9zev4:22.65 9zdog:22.80 9zcow:22.95 9zbi8:23.10 9zaio:23.25 9z9j4:23.40 9z8jk:23.55 9z7cw:23.70 9z6dc:23.85 9z5ds:24.00 9z4e8:24.15 9z37k:24.30 9z280:24.45 9z11c:24.60 9z01s:24.75 9yyv4:24.90 9yxvk:25.05 9ywow:25.20 9xh4w:25.35 9w1s0:25.50 9um80:25.65 9t6v4:25.80 9rri8:25.95 9oxs0:26.10 9m3uo:26.25 9j9xc:26.40 9gg74:26.55 9dm9s:26.70 9ascg:26.85 97yf4:27.00 954ow:27.15 92ark:27.30 8zh1c:27.45 8wn40:27.60 8ttds:27.75 8qzgg:27.90 8o5q8:28.05 8lbsw:28.20 8ihvk:28.35 8fo5c:28.50 8bfuo:28.65 877k0:28.80 81kow:28.95 7vy0w:29.10 7owlc:29.25 7hvcw:29.40 7aubk:29.55 72eio:29.70 6vda8:29.85 6oc1s:30.00 6hatc:30.15 6a9kw:30.30 638jk:30.45 5w7b4:30.60 5nri8:30.75 5gq9s:30.90 59p1c:31.05 52nsw:31.20 4u800:31.35 4olj4:31.50 4hkao:31.65 4aj28:31.80 46b5s:32.00',
    lst: '7uccf:0.02 7oq2n:200.00 7j3sv:200.60 7dhj3:201.20 77v9b:201.80 728zj:202.40 6wmpr:203.00 6r0fz:203.60 6le67:204.20 6frwf:204.80 6a5mn:205.40 64jcv:206.00 5yx33:206.60 5tatb:207.20 5nojj:207.80 5i29r:208.40 5cfzz:209.00 56tq7:209.60 517gf:210.20 4vl6n:210.80 4pywv:211.40 4kcn3:212.00 4eqdb:212.60 4943j:213.20 43htr:213.80 3xvjz:214.40 3s9a7:215.00 3mn0f:215.60 3h0qn:216.20 3begv:216.80 35s73:217.40 305xb:218.00 2ujnj:218.60 2oxdr:219.20 2jb3z:219.80 2dou7:220.40 282kf:221.00 22gan:221.60 1wu0v:222.20 1r7r3:222.80 1llhb:223.40 1fz7j:224.00 1acxr:224.60 14qnz:225.20 z4e7:225.80 ti4f:226.40 nvun:227.00 i9kv:227.60 cnb3:228.20 711b:228.80 1erj:229.40 267:230.00 35r:230.60 45b:231.20 5bz:231.80 6bj:232.40 7b3:233.00 8an:233.60 9a7:234.20 a9r:234.80 b9b:235.40 c8v:236.00 d8f:236.60 e7z:237.20 fen:237.80 ge7:238.40 hdr:239.00 idb:239.60 jcv:240.20 kcf:240.80 lbz:241.40 mbj:242.00 nb3:242.60 oan:243.20 phb:243.80 qgv:244.40 rgf:245.00 sfz:245.60 tfj:246.20 uf3:246.80 ven:247.40 we7:248.00 xdr:248.60 ydb:249.20 zjz:249.80 10jj:250.40 11j3:251.00 12in:251.60 13i7:252.20 14hr:252.80 15hb:253.40 16gv:254.00 17gf:254.60 18fz:255.20 19mn:255.80 1am7:256.40 1blr:257.00 1clb:257.60 1dkv:258.20 1ekf:258.80 70tz:259.40 gusm:260.00 mh26:260.60 qor9:261.20 wb0t:261.80 11xac:262.40 164zg:263.00 1br8z:263.60 1fyy3:264.20 1ll7m:264.80 1r7h6:265.40 1vf69:266.00 211ft:266.60 26npc:267.20 2aveg:267.80 2ghnz:268.40 2m3xj:269.00 2qbmm:269.60 2vxw6:270.20 31k5p:270.80 35rut:271.40 3be4c:272.00 3fltg:272.60 3l82z:273.20 3qucj:273.80 3v21m:274.40 40ob6:275.00 46akp:275.60 4ai9t:276.20 4g4jk:276.80 4lqtc:277.40 4pyio:278.00 4vksg:278.60 51728:279.20 55erk:279.80 5b11c:280.40 5f8qo:281.00 5kv0g:281.60 5qha8:282.20 5uozk:282.80 60b9c:283.40 65xj4:284.00 6a58g:284.60 6fri8:285.20 6lds0:285.80 6plhc:286.40 6v7r4:287.00 70u0w:287.60 751q8:288.20 7ao00:288.80 7evpc:289.40 7q48w:290.00 7uby8:290.60 7zy80:291.20 85khs:291.80 89s74:292.40 8fegw:293.00 8l0qo:293.60 8p8g0:294.20 8uups:294.80 90gzk:295.40 94oow:296.00 9aayo:296.60 9eio0:297.20 9k4xs:297.80 9pr7k:298.40 9tyww:299.00 9zl6o:299.60 9zksg:300.20 9zk74:300.80 9zjls:301.40 9zj0g:302.00 9zif4:302.60 9zhts:303.20 9zh8g:303.80 9zgn4:304.40 9zg1s:305.00 9zfgg:305.60 9zev4:306.20 9ze9s:306.80 9zdog:307.40 9zd34:308.00 9zchs:308.60 9zbwg:309.20 9zbb4:309.80 9zaps:310.40 9za4g:311.00 9z9j4:311.60 9z8xs:312.20 9z8cg:312.80 9z7r4:313.40 9z75s:314.00 9z6kg:314.60 9z5z4:315.20 9z5ds:315.80 9z4sg:316.40 9z474:317.00 9z3ls:317.60 9z30g:318.20 9z2f4:318.80 9z1ts:319.40 9z0n4:320.00 9z01s:320.60 9yzgg:321.20 9yyv4:321.80 9yy9s:322.40 9yxog:323.00 9yx34:323.60 9ywhs:324.20 9yvwg:324.80 9yvb4:325.40 9yups:326.00 9yu4g:326.60 9ytj4:327.20 9ysxs:327.80 9yscg:328.40 9yrr4:329.00 9yr5s:329.60 9yqkg:330.20 9ypz4:330.80 9ypds:331.40 9yosg:332.00 9yo74:332.60 9ynls:333.20 9yn0g:333.80 9ymf4:334.40 9ylts:335.00 9yl8g:335.60 9ykn4:336.20 9yk1s:336.80 9yjgg:337.40 9yiv4:338.00 9yi9s:338.60 9yhog:339.20 9yh34:339.80 9yghs:340.40 9yfwg:341.00 9yfb4:341.60 9yeps:342.20 9ye4g:342.80 9ydj4:343.40 9ycxs:344.00 9yccg:344.60 9ybr4:345.20 9yb5s:345.80 9yakg:346.40 9y9z4:347.00 9y9ds:347.60 9y8sg:348.20 9y874:348.80 9y7ls:349.40 9y70g:350.02'
};


/* ===== WEBGIS v3 =====
 * 1. Map-tool state (one tool owns map clicks at a time) + non-blocking notices.
 * 2. Pixel decoding of NASA GIBS tiles through the published colormaps (values, not colours).
 * 3. Environmental zoning on a grid: IGBP land cover + NDVI + DEM + population + LST,
 *    with per-layer contribution (ablation), two-year change matrix and per-polygon statistics.
 * 4. Point identify panel, VN-2000 TM-3/UTM converter (TT 973/2001 central meridians),
 *    terrain profile, PSMSL tide gauges (embedded, cited) and resilient Overpass access.
 */

/* ---------- 1. Map tool state & notices ---------- */
const mapToolState = { profile: false, coordPick: false, climatePick: false };

function isMapToolBusy() {
    return Boolean(isMeasuring || currentDrawMode || isAddingMode ||
        (typeof pointAnalysisArmed !== 'undefined' && pointAnalysisArmed) ||
        mapToolState.profile || mapToolState.coordPick);
}

function showToast(message, kind = 'info') {
    let stack = document.getElementById('toast-stack');
    if (!stack) {
        stack = document.createElement('div');
        stack.id = 'toast-stack';
        stack.className = 'toast-stack';
        stack.setAttribute('role', 'status');
        stack.setAttribute('aria-live', 'polite');
        document.body.appendChild(stack);
    }
    const toast = document.createElement('div');
    toast.className = `toast toast-${kind}`;
    toast.textContent = String(message ?? '');
    stack.appendChild(toast);
    setTimeout(() => toast.classList.add('is-leaving'), 4200);
    setTimeout(() => toast.remove(), 4700);
}
/* alert() blocked every tool; notices now appear as toasts. prompt()/confirm() keep native behaviour. */
window.alert = message => showToast(String(message ?? '').replace(/^[✅⚠️❌🎯🎨📏]\s*/u, ''), /lỗi|không|⚠|❌/i.test(String(message)) ? 'warn' : 'info');

/* ---------- 2. GIBS colormap decoding ---------- */
const IGBP_CLASSES = {
    1: 'Rừng lá kim thường xanh', 2: 'Rừng lá rộng thường xanh', 3: 'Rừng lá kim rụng lá', 4: 'Rừng lá rộng rụng lá',
    5: 'Rừng hỗn giao', 6: 'Cây bụi rậm', 7: 'Cây bụi thưa', 8: 'Savan cây gỗ', 9: 'Savan', 10: 'Đồng cỏ',
    11: 'Đất ngập nước thường xuyên', 12: 'Đất trồng trọt', 13: 'Đô thị & xây dựng', 14: 'Khảm trồng trọt / thảm tự nhiên',
    15: 'Băng tuyết', 16: 'Đất trống', 17: 'Mặt nước', 255: 'Chưa phân loại'
};
const rgbKey = (r, g, b) => (r << 16) | (g << 8) | b;

function buildDecoders() {
    const decoders = {};
    const igbpClasses = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 255];
    const igbp = new Map();
    GIBS_COLORMAP_RAW.igbp.split(';').forEach((entry, index) => {
        const [rgb] = entry.split('||');
        const [r, g, b] = rgb.split(',').map(Number);
        igbp.set(rgbKey(r, g, b), igbpClasses[index]);
    });
    decoders.igbp = { kind: 'class', map: igbp };
    const gpw = new Map();
    GIBS_COLORMAP_RAW.gpw.split(';').forEach(entry => {
        const [rgb, low, high] = entry.split('|');
        const [r, g, b] = rgb.split(',').map(Number);
        const lo = Number(low);
        const hi = Number(high);
        gpw.set(rgbKey(r, g, b), hi > 100000 ? lo : (lo + hi) / 2);
    });
    decoders.gpw = { kind: 'value', map: gpw };
    ['ndvi', 'sst', 'lst'].forEach(name => {
        const entries = GIBS_COLORMAP_RAW[name].split(' ').map(item => {
            const [code, low] = item.split(':');
            return { color: parseInt(code, 36), low: low === '-INF' ? -Infinity : Number(low) };
        });
        const map = new Map();
        entries.forEach((entry, index) => {
            const next = entries[index + 1];
            const prev = entries[index - 1];
            let value;
            if (!Number.isFinite(entry.low)) value = next.low - (entries[index + 2].low - next.low) / 2;
            else if (next) value = (entry.low + next.low) / 2;
            else value = entry.low + (entry.low - prev.low) / 2;
            if (name === 'lst') value -= 273.15;
            if (!map.has(entry.color)) map.set(entry.color, value);
        });
        decoders[name] = { kind: 'value', map };
    });
    return decoders;
}
const GIBS_DECODERS = buildDecoders();

const SAMPLE_LAYERS = {
    igbp: { label: 'Lớp phủ đất IGBP', tms: 'GoogleMapsCompatible_Level8', maxZoom: 8, decoder: 'igbp', native: '500 m', catalogKey: 'landcover', id: 'MODIS_Combined_L3_IGBP_Land_Cover_Type_Annual' },
    ndvi: { label: 'NDVI tháng', tms: 'GoogleMapsCompatible_Level7', maxZoom: 7, decoder: 'ndvi', native: '1 km', catalogKey: 'ndvi-monthly', id: 'MODIS_Terra_L3_NDVI_Monthly', unit: '' },
    gpw: { label: 'Mật độ dân số GPW', tms: 'GoogleMapsCompatible_Level7', maxZoom: 7, decoder: 'gpw', native: '~1 km', catalogKey: 'population', unit: 'người/km²' },
    lst: { label: 'Nhiệt độ bề mặt (tháng)', tms: 'GoogleMapsCompatible_Level6', maxZoom: 6, decoder: 'lst', native: '~5 km', catalogKey: 'lst-monthly', id: 'MODIS_Terra_L3_Land_Surface_Temp_Monthly_Day', unit: '°C' },
    sst: { label: 'Nhiệt độ mặt biển', tms: 'GoogleMapsCompatible_Level7', maxZoom: 7, decoder: 'sst', native: '~1 km', catalogKey: 'sst', id: 'GHRSST_L4_MUR_Sea_Surface_Temperature', unit: '°C' }
};
const DECODABLE_CATALOG = { landcover: 'igbp', 'ndvi-monthly': 'ndvi', population: 'gpw', 'lst-monthly': 'lst', sst: 'sst' };

const tileCache = new Map();
function gibsTileUrl(layerId, date, tms, z, x, y) {
    return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${layerId}/default/${date}/${tms}/${z}/${y}/${x}.png`;
}

async function fetchTilePixels(url) {
    if (tileCache.has(url)) return tileCache.get(url);
    const job = (async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 20000);
        try {
            const response = await fetch(url, { signal: controller.signal });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const bitmap = await createImageBitmap(await response.blob());
            const canvas = typeof OffscreenCanvas !== 'undefined'
                ? new OffscreenCanvas(bitmap.width, bitmap.height)
                : Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height });
            const context = canvas.getContext('2d', { willReadFrequently: true });
            context.drawImage(bitmap, 0, 0);
            return { width: bitmap.width, height: bitmap.height, data: context.getImageData(0, 0, bitmap.width, bitmap.height).data };
        } finally {
            clearTimeout(timer);
        }
    })();
    tileCache.set(url, job);
    job.catch(() => tileCache.delete(url));
    return job;
}

function lngLatToWorldPixel(lng, lat, zoom) {
    const size = 256 * Math.pow(2, zoom);
    const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
    const sin = Math.sin(clampedLat * Math.PI / 180);
    return {
        x: (lng + 180) / 360 * size,
        y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size
    };
}

function decodePixel(decoderName, data, offset) {
    if (data[offset + 3] === 0) return { status: 'nodata' };
    const decoder = GIBS_DECODERS[decoderName];
    const value = decoder.map.get(rgbKey(data[offset], data[offset + 1], data[offset + 2]));
    return value === undefined ? { status: 'unmatched' } : { status: 'ok', value };
}

async function runPool(items, limit, worker) {
    const results = new Array(items.length);
    let cursor = 0;
    const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (cursor < items.length) {
            const index = cursor++;
            results[index] = await worker(items[index], index);
        }
    });
    await Promise.all(runners);
    return results;
}

/* points: [{lng, lat}], returns per point the decoded value (class number or value) or null */
async function sampleGibsLayer(layerKey, layerId, date, points, zoom, onTile) {
    const spec = SAMPLE_LAYERS[layerKey];
    const z = Math.min(spec.maxZoom, Math.max(1, zoom));
    const locations = points.map(point => {
        const world = lngLatToWorldPixel(point.lng, point.lat, z);
        return { tx: Math.floor(world.x / 256), ty: Math.floor(world.y / 256), px: Math.floor(world.x) % 256, py: Math.floor(world.y) % 256 };
    });
    const tileKeys = [...new Set(locations.map(location => `${location.tx},${location.ty}`))];
    const tiles = new Map();
    const failures = [];
    await runPool(tileKeys, 6, async key => {
        const [tx, ty] = key.split(',').map(Number);
        try {
            tiles.set(key, await fetchTilePixels(gibsTileUrl(layerId, date, spec.tms, z, tx, ty)));
        } catch (error) {
            failures.push(error.message || String(error));
        }
        if (onTile) onTile();
    });
    const counts = { ok: 0, nodata: 0, unmatched: 0, missingTile: 0 };
    const values = locations.map(location => {
        const tile = tiles.get(`${location.tx},${location.ty}`);
        if (!tile) { counts.missingTile += 1; return null; }
        const result = decodePixel(spec.decoder, tile.data, (location.py * tile.width + location.px) * 4);
        counts[result.status] += 1;
        return result.status === 'ok' ? result.value : null;
    });
    return { values, counts, zoom: z, tileCount: tileKeys.length, failures };
}

async function resolveLayerDate(layerKey, year, month) {
    const spec = SAMPLE_LAYERS[layerKey];
    const mm = String(month).padStart(2, '0');
    if (layerKey === 'gpw') {
        const years = [2000, 2005, 2010, 2015, 2020];
        const applied = nearestSeriesYear(years, year);
        return { layerId: `GPW_Population_Density_${applied}`, date: 'default', label: String(applied), snapped: applied !== year };
    }
    const requested = layerKey === 'igbp' ? `${year}-01-01` : layerKey === 'sst' ? `${year}-${mm}-15` : `${year}-${mm}-01`;
    const entry = environmentalCatalogByKey[spec.catalogKey];
    const coverage = entry ? await getCatalogCoverage(entry) : null;
    if (!coverage?.ranges?.length) return { layerId: spec.id, date: requested, label: requested, snapped: false };
    const snapped = snapDateToCoverage(requested, coverage.ranges);
    return { layerId: spec.id, date: snapped.date, label: snapped.date, snapped: !snapped.inCoverage, coverageSource: coverage.source };
}

/* ---------- Elevation (Open-Meteo, Copernicus GLO-90, EGM2008) ---------- */
async function fetchElevations(points, onBatch) {
    const out = new Array(points.length).fill(null);
    const batches = [];
    for (let index = 0; index < points.length; index += 100) batches.push(index);
    let failed = 0;
    await runPool(batches, 2, async start => {
        const slice = points.slice(start, start + 100);
        const params = `latitude=${slice.map(p => p.lat.toFixed(5)).join(',')}&longitude=${slice.map(p => p.lng.toFixed(5)).join(',')}`;
        try {
            const response = await fetch(`https://api.open-meteo.com/v1/elevation?${params}`);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = await response.json();
            (data.elevation || []).forEach((value, offset) => {
                out[start + offset] = Number.isFinite(Number(value)) ? Number(value) : null;
            });
        } catch (error) {
            failed += 1;
        }
        if (onBatch) onBatch();
    });
    return { values: out, failedBatches: failed, batchCount: batches.length };
}

/* ---------- 3. Environmental zoning ---------- */
const ZONES = [
    { code: 0, name: 'Thiếu dữ liệu', color: '#c9d1d6', advice: 'Bổ sung dữ liệu hoặc đổi năm/khu vực.' },
    { code: 1, name: 'Mặt nước (biển, hồ, sông)', color: '#2f80c0', advice: 'Theo dõi chất lượng nước, bồi lắng; đối chiếu SST/diệp lục cho vùng biển.' },
    { code: 2, name: 'Đất ngập nước / bãi triều', color: '#4fb3a9', advice: 'Ưu tiên bảo tồn; hạn chế san lấp, chuyển đổi sang ao nuôi.' },
    { code: 3, name: 'Vùng thấp ven biển (dễ ngập)', color: '#f2a541', advice: 'Ưu tiên đánh giá ngập triều/nước dâng; khảo sát cao độ thực địa theo VN-2000.' },
    { code: 4, name: 'Đô thị / dân cư tập trung', color: '#c0392b', advice: 'Theo dõi đảo nhiệt, thoát nước, áp lực mở rộng lên đất ven biển.' },
    { code: 5, name: 'Rừng đầu nguồn (rừng ở cao độ lớn)', color: '#1e6b3a', advice: 'Bảo vệ nghiêm ngặt; theo dõi mất rừng qua các năm.' },
    { code: 6, name: 'Rừng & thảm thực vật dày', color: '#3f9a4f', advice: 'Duy trì độ che phủ; theo dõi NDVI suy giảm.' },
    { code: 7, name: 'Nông nghiệp', color: '#e8d16a', advice: 'Theo dõi chuyển đổi đất, xâm nhập mặn ở vùng thấp.' },
    { code: 8, name: 'Cây bụi / đồng cỏ / savan', color: '#b9c97a', advice: 'Vùng đệm; có thể phục hồi rừng.' },
    { code: 9, name: 'Đất trống / suy thoái', color: '#a67c52', advice: 'Kiểm tra khai thác, cát, xói mòn; ưu tiên phục hồi.' }
];
const ZONE_BY_CODE = Object.fromEntries(ZONES.map(zone => [zone.code, zone]));
const ZONING_INPUTS = {
    igbp: { label: 'Lớp phủ đất IGBP (năm)', role: 'Phân loại nền: nước, ngập nước, đô thị, rừng, nông nghiệp, cây bụi, đất trống', required: true },
    dem: { label: 'Cao độ DSM (Copernicus GLO-90)', role: 'Tách vùng thấp ven biển và rừng đầu nguồn' },
    ndvi: { label: 'NDVI tháng', role: 'Nhận thêm rừng trong savan cây gỗ; phát hiện thảm thực vật suy thoái' },
    gpw: { label: 'Mật độ dân số GPW', role: 'Nhận vùng dân cư tập trung ngoài lớp đô thị IGBP' },
    lst: { label: 'Nhiệt độ bề mặt tháng', role: 'Gắn cờ điểm nóng (không đổi vùng)' }
};

function readZoningThresholds() {
    const read = (id, fallback) => {
        const value = Number(document.getElementById(id)?.value);
        return Number.isFinite(value) ? value : fallback;
    };
    return {
        lowland: read('zoning-th-lowland', 5),
        coastKm: read('zoning-th-coast', 5),
        urbanDensity: read('zoning-th-urban', 1000),
        forestNdvi: read('zoning-th-forest', 0.6),
        bareNdvi: read('zoning-th-bare', 0.2),
        upland: read('zoning-th-upland', 300),
        hotLst: read('zoning-th-hot', 35)
    };
}

function classifyCell(cell, th, use) {
    const cls = cell.igbp;
    if (cls === null || cls === undefined || cls === 15 || cls === 255) return { zone: 0, by: [] };
    if (cls === 17) return { zone: 1, by: ['igbp'] };
    if (cls === 11) return { zone: 2, by: ['igbp'] };
    if (use.dem && Number.isFinite(cell.dem) && cell.dem < th.lowland && Number.isFinite(cell.distWaterKm) && cell.distWaterKm <= th.coastKm) {
        return { zone: 3, by: ['dem', 'igbp'] };
    }
    if (cls === 13) return { zone: 4, by: ['igbp'] };
    if (use.gpw && Number.isFinite(cell.gpw) && cell.gpw >= th.urbanDensity) return { zone: 4, by: ['gpw'] };
    const forestClass = cls >= 1 && cls <= 5;
    const ndviForest = cls === 8 && use.ndvi && Number.isFinite(cell.ndvi) && cell.ndvi >= th.forestNdvi;
    if (forestClass || ndviForest) {
        const by = forestClass ? ['igbp'] : ['igbp', 'ndvi'];
        if (use.dem && Number.isFinite(cell.dem) && cell.dem >= th.upland) return { zone: 5, by: [...by, 'dem'] };
        return { zone: 6, by };
    }
    if (cls === 16) return { zone: 9, by: ['igbp'] };
    if (use.ndvi && Number.isFinite(cell.ndvi) && cell.ndvi < th.bareNdvi) return { zone: 9, by: ['ndvi'] };
    if (cls === 12 || cls === 14) return { zone: 7, by: ['igbp'] };
    if (cls >= 6 && cls <= 10) return { zone: 8, by: ['igbp'] };
    return { zone: 0, by: [] };
}

function cellAreaKm2(south, north, west, east) {
    const R = 6371.0088;
    return R * R * Math.abs((east - west) * Math.PI / 180) * Math.abs(Math.sin(north * Math.PI / 180) - Math.sin(south * Math.PI / 180));
}

function waterDistanceKm(cells, cols, rows, cellKmX, cellKmY) {
    const distance = new Array(cells.length).fill(Infinity);
    const queue = [];
    cells.forEach((cell, index) => {
        if (cell.igbp === 17 || cell.igbp === 11) { distance[index] = 0; queue.push(index); }
    });
    // multi-source BFS on 8-neighbourhood, distances in km
    const steps = [[1, 0, cellKmX], [-1, 0, cellKmX], [0, 1, cellKmY], [0, -1, cellKmY],
        [1, 1, Math.hypot(cellKmX, cellKmY)], [-1, 1, Math.hypot(cellKmX, cellKmY)], [1, -1, Math.hypot(cellKmX, cellKmY)], [-1, -1, Math.hypot(cellKmX, cellKmY)]];
    for (let head = 0; head < queue.length; head += 1) {
        const index = queue[head];
        const col = index % cols;
        const row = Math.floor(index / cols);
        for (const [dc, dr, km] of steps) {
            const c = col + dc;
            const r = row + dr;
            if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
            const next = r * cols + c;
            if (distance[index] + km < distance[next] - 1e-9) {
                distance[next] = distance[index] + km;
                queue.push(next);
            }
        }
    }
    return distance;
}

function zoningExtent() {
    const mode = document.getElementById('zoning-extent')?.value || 'view';
    if (mode === 'aoi') {
        if (!activeStudyArea) throw new Error('Chưa có AOI. Vẽ polygon hoặc chọn ranh giới trong tab Lớp dữ liệu.');
        const bounds = activeStudyArea.getBounds();
        return { mode, label: 'AOI đang chọn', south: bounds.getSouth(), north: bounds.getNorth(), west: bounds.getWest(), east: bounds.getEast(), geometry: activeStudyArea.toGeoJSON().geometry };
    }
    if (mode === 'region') {
        const region = getEnvironmentalRegion();
        return { mode, label: document.getElementById('environment-region')?.selectedOptions[0]?.textContent || 'Vùng quan sát', ...region };
    }
    const bounds = map.getBounds();
    return { mode, label: 'Khung nhìn hiện tại', south: bounds.getSouth(), north: bounds.getNorth(), west: bounds.getWest(), east: bounds.getEast() };
}

function buildGrid(extent, cellsOnLongSide) {
    const dLng = extent.east - extent.west;
    const dLat = extent.north - extent.south;
    if (!(dLng > 0 && dLat > 0)) throw new Error('Phạm vi phân tích không hợp lệ.');
    const cellDeg = Math.max(dLng, dLat) / cellsOnLongSide;
    const cols = Math.max(1, Math.ceil(dLng / cellDeg - 1e-9));
    const rows = Math.max(1, Math.ceil(dLat / cellDeg - 1e-9));
    if (cols * rows > 6000) throw new Error(`Lưới ${cols}×${rows} quá lớn (tối đa 6.000 ô). Giảm số ô hoặc thu nhỏ phạm vi.`);
    const cells = [];
    for (let row = 0; row < rows; row += 1) {
        for (let col = 0; col < cols; col += 1) {
            const west = extent.west + col * cellDeg;
            const north = extent.north - row * cellDeg;
            const east = Math.min(extent.east, west + cellDeg);
            const south = Math.max(extent.south, north - cellDeg);
            const lat = (south + north) / 2;
            const lng = (west + east) / 2;
            const inside = extent.geometry ? pointInAoi([lng, lat], extent.geometry) : true;
            cells.push({ row, col, west, east, south, north, lat, lng, inside, areaKm2: cellAreaKm2(south, north, west, east) });
        }
    }
    const midLat = (extent.south + extent.north) / 2;
    return { cells, cols, rows, cellDeg, cellKmX: cellDeg * 111.32 * Math.cos(midLat * Math.PI / 180), cellKmY: cellDeg * 110.57 };
}

function zoomForCell(cellDeg, samplesPerCellSide) {
    const wantedPixelDeg = cellDeg / (samplesPerCellSide + 1);
    return Math.max(2, Math.ceil(Math.log2(360 / (256 * wantedPixelDeg))));
}

function subSamplePoints(cell, n) {
    const points = [];
    for (let i = 1; i <= n; i += 1) {
        for (let j = 1; j <= n; j += 1) {
            points.push({ lng: cell.west + (cell.east - cell.west) * i / (n + 1), lat: cell.south + (cell.north - cell.south) * j / (n + 1) });
        }
    }
    return points;
}

function aggregate(values, kind) {
    const valid = values.filter(value => value !== null && value !== undefined && Number.isFinite(value));
    if (!valid.length) return null;
    if (kind === 'class') {
        const counts = new Map();
        valid.forEach(value => counts.set(value, (counts.get(value) || 0) + 1));
        return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
    }
    return valid.reduce((sum, value) => sum + value, 0) / valid.length;
}

const zoningState = { running: false, result: null };

function setZoningProgress(done, total, text) {
    const box = document.getElementById('zoning-progress');
    if (!box) return;
    box.hidden = false;
    const bar = box.querySelector('i');
    if (bar) bar.style.width = `${total ? Math.round(done / total * 100) : 0}%`;
    const label = box.querySelector('span');
    if (label) label.textContent = text;
}

async function sampleYear(grid, year, month, use, progress) {
    const n = 3;
    const pointsByCell = grid.cells.map(cell => cell.inside ? subSamplePoints(cell, n) : []);
    const flat = pointsByCell.flat();
    const zoom = zoomForCell(grid.cellDeg, n);
    const layers = {};
    for (const key of ['igbp', 'ndvi', 'gpw', 'lst']) {
        if (key !== 'igbp' && !use[key]) continue;
        const resolved = await resolveLayerDate(key, year, month);
        progress(`Đang đọc ${SAMPLE_LAYERS[key].label} (${resolved.label})…`);
        const sampled = await sampleGibsLayer(key, resolved.layerId, resolved.date, flat, zoom, () => progress());
        layers[key] = { ...sampled, date: resolved.label, snapped: resolved.snapped, coverageSource: resolved.coverageSource };
    }
    let cursor = 0;
    const perCell = pointsByCell.map(points => {
        const slice = { start: cursor, end: cursor + points.length };
        cursor += points.length;
        return slice;
    });
    const values = grid.cells.map((cell, index) => {
        const { start, end } = perCell[index];
        const out = {};
        Object.entries(layers).forEach(([key, sampled]) => {
            out[key] = end > start ? aggregate(sampled.values.slice(start, end), GIBS_DECODERS[SAMPLE_LAYERS[key].decoder].kind) : null;
        });
        return out;
    });
    return { values, layers, zoom };
}

function classifyGrid(grid, values, dem, distance, th, use) {
    return grid.cells.map((cell, index) => {
        if (!cell.inside) return null;
        const data = { ...values[index], dem: dem ? dem[index] : null, distWaterKm: distance[index] };
        return { ...classifyCell(data, th, use), data };
    });
}

function summarizeZones(grid, classified) {
    const totals = new Map(ZONES.map(zone => [zone.code, { cells: 0, km2: 0 }]));
    let insideKm2 = 0;
    classified.forEach((item, index) => {
        if (!item) return;
        const bucket = totals.get(item.zone);
        bucket.cells += 1;
        bucket.km2 += grid.cells[index].areaKm2;
        insideKm2 += grid.cells[index].areaKm2;
    });
    return { totals, insideKm2 };
}

window.runZoning = async function() {
    if (zoningState.running) return;
    const status = document.getElementById('zoning-status');
    const say = (text, isError = false) => {
        if (!status) return;
        status.textContent = text;
        status.classList.toggle('is-error', isError);
    };
    const button = document.getElementById('zoning-run');
    zoningState.running = true;
    if (button) button.disabled = true;
    try {
        const extent = zoningExtent();
        const cellsOnLongSide = Math.max(8, Math.min(96, Math.round(Number(document.getElementById('zoning-cells')?.value) || 48)));
        const year = Math.round(Number(document.getElementById('zoning-year')?.value) || 2020);
        const yearBRaw = document.getElementById('zoning-year-b')?.value;
        const yearB = yearBRaw ? Math.round(Number(yearBRaw)) : null;
        const month = Math.round(Number(document.getElementById('zoning-month')?.value) || 4);
        if (year < 2001 || year > 2024 || (yearB !== null && (yearB < 2001 || yearB > 2024 || yearB === year))) {
            throw new Error('Năm phải trong 2001–2024 (độ phủ lớp phủ IGBP) và hai năm phải khác nhau.');
        }
        const use = {
            igbp: true,
            dem: document.getElementById('zoning-use-dem')?.checked !== false,
            ndvi: document.getElementById('zoning-use-ndvi')?.checked !== false,
            gpw: document.getElementById('zoning-use-gpw')?.checked !== false,
            lst: document.getElementById('zoning-use-lst')?.checked !== false
        };
        const th = readZoningThresholds();
        const grid = buildGrid(extent, cellsOnLongSide);
        const insideCells = grid.cells.filter(cell => cell.inside);
        if (!insideCells.length) throw new Error('Không có ô lưới nào nằm trong phạm vi.');
        if (use.dem && insideCells.length > 3000) {
            // Keep DEM: dropping it silently changes upland-forest and coastal-lowland zones
            showToast(`Lưới ${insideCells.length} ô cần ${Math.ceil(insideCells.length / 100)} yêu cầu cao độ Open-Meteo, có thể mất thêm vài chục giây.`, 'info');
        }
        let done = 0;
        const totalSteps = 4 * 6 * (yearB ? 2 : 1) + (use.dem ? Math.ceil(insideCells.length / 100) : 0);
        const progress = text => {
            if (text) say(text);
            else done += 1;
            setZoningProgress(Math.min(done, totalSteps), totalSteps, `${Math.min(100, Math.round(done / totalSteps * 100))}%`);
        };
        say(`Lưới ${grid.cols}×${grid.rows} ô (${grid.cellKmX.toFixed(1)} × ${grid.cellKmY.toFixed(1)} km), ${insideCells.length} ô trong phạm vi.`);

        const sampledA = await sampleYear(grid, year, month, use, progress);
        let dem = null;
        let demInfo = null;
        if (use.dem) {
            say('Đang lấy cao độ DSM cho từng ô…');
            const elevation = await fetchElevations(insideCells.map(cell => ({ lat: cell.lat, lng: cell.lng })), () => progress());
            dem = new Array(grid.cells.length).fill(null);
            let k = 0;
            grid.cells.forEach((cell, index) => { if (cell.inside) dem[index] = elevation.values[k++]; });
            demInfo = elevation;
        }
        const distanceA = waterDistanceKm(sampledA.values, grid.cols, grid.rows, grid.cellKmX, grid.cellKmY);
        const classifiedA = classifyGrid(grid, sampledA.values, dem, distanceA, th, use);

        // Layer contribution: re-classify without each optional layer and count changed cells
        const contribution = {};
        const insideCount = classifiedA.filter(Boolean).length;
        ['dem', 'ndvi', 'gpw'].forEach(key => {
            if (!use[key]) return;
            const without = classifyGrid(grid, sampledA.values, dem, distanceA, th, { ...use, [key]: false });
            let changed = 0;
            let changedKm2 = 0;
            classifiedA.forEach((item, index) => {
                if (item && without[index] && item.zone !== without[index].zone) { changed += 1; changedKm2 += grid.cells[index].areaKm2; }
            });
            contribution[key] = { changed, changedKm2, share: insideCount ? changed / insideCount : 0 };
        });
        const decisive = { igbp: 0, dem: 0, ndvi: 0, gpw: 0 };
        classifiedA.forEach(item => { if (item) item.by.forEach(key => { decisive[key] = (decisive[key] || 0) + 1; }); });

        let change = null;
        if (yearB) {
            const sampledB = await sampleYear(grid, yearB, month, use, progress);
            const distanceB = waterDistanceKm(sampledB.values, grid.cols, grid.rows, grid.cellKmX, grid.cellKmY);
            const classifiedB = classifyGrid(grid, sampledB.values, dem, distanceB, th, use);
            const matrix = new Map();
            let changedKm2 = 0;
            classifiedA.forEach((item, index) => {
                const other = classifiedB[index];
                if (!item || !other) return;
                const key = `${other.zone}>${item.zone}`;
                matrix.set(key, (matrix.get(key) || 0) + grid.cells[index].areaKm2);
                if (other.zone !== item.zone) changedKm2 += grid.cells[index].areaKm2;
            });
            change = { yearB, sampled: sampledB, classified: classifiedB, matrix, changedKm2 };
        }

        const result = { extent, grid, year, month, use, th, sampled: sampledA, dem, demInfo, distance: distanceA, classified: classifiedA, contribution, decisive, insideCount, change, createdAt: new Date().toISOString() };
        zoningState.result = result;
        registerZoningLayer(result);
        renderZoningResult(result);
        setZoningProgress(1, 1, '100%');
        say(`Hoàn tất: ${insideCount} ô được phân vùng cho năm ${year}${yearB ? ` và so sánh với ${yearB}` : ''}.`);
        refreshMonitoringSuite();
    } catch (error) {
        say(error.message || String(error), true);
    } finally {
        zoningState.running = false;
        if (button) button.disabled = false;
        const box = document.getElementById('zoning-progress');
        if (box) setTimeout(() => { box.hidden = true; }, 800);
    }
};

function zoningFeatureCollection(result) {
    const features = [];
    result.classified.forEach((item, index) => {
        if (!item) return;
        const cell = result.grid.cells[index];
        const zone = ZONE_BY_CODE[item.zone];
        const d = item.data;
        const flags = [];
        if (item.zone === 4 && Number.isFinite(d.dem) && d.dem < result.th.lowland) flags.push('Đô thị vùng thấp');
        if (Number.isFinite(d.lst) && d.lst >= result.th.hotLst) flags.push(`Bề mặt nóng ≥ ${result.th.hotLst} °C`);
        const previous = result.change?.classified[index];
        features.push({
            type: 'Feature',
            geometry: { type: 'Polygon', coordinates: [[[cell.west, cell.south], [cell.east, cell.south], [cell.east, cell.north], [cell.west, cell.north], [cell.west, cell.south]]] },
            properties: {
                'Vùng': zone.name,
                'Mã vùng': item.zone,
                'Lớp phủ IGBP': d.igbp !== null && d.igbp !== undefined ? `${d.igbp} · ${IGBP_CLASSES[d.igbp] || ''}` : 'không có',
                'NDVI': Number.isFinite(d.ndvi) ? Number(d.ndvi.toFixed(3)) : 'không dùng/không có',
                'Cao độ DSM (m, EGM2008)': Number.isFinite(d.dem) ? Number(d.dem.toFixed(1)) : 'không dùng/không có',
                'Cách mặt nước (km)': Number.isFinite(d.distWaterKm) ? Number(d.distWaterKm.toFixed(1)) : 'không xác định',
                'Mật độ dân số (người/km²)': Number.isFinite(d.gpw) ? Math.round(d.gpw) : 'không dùng/không có',
                'LST (°C)': Number.isFinite(d.lst) ? Number(d.lst.toFixed(1)) : 'không dùng/không có',
                'Quyết định bởi': item.by.map(key => ZONING_INPUTS[key]?.label || key).join(' + ') || '—',
                'Cờ': flags.join('; ') || '—',
                ...(previous ? { [`Vùng năm ${result.change.yearB}`]: ZONE_BY_CODE[previous.zone].name } : {}),
                'Diện tích ô (km²)': Number(cell.areaKm2.toFixed(3)),
                _fill: zone.color
            }
        });
    });
    return { type: 'FeatureCollection', features };
}

function registerZoningLayer(result) {
    removeEnvironmentalSourceLayers('zoning');
    const data = zoningFeatureCollection(result);
    const config = {
        id: ++environmentalOverlayId,
        name: `Phân vùng môi trường · ${result.year}${result.change ? ` (so với ${result.change.yearB})` : ''}`,
        category: 'landcover',
        type: 'geojson',
        source: 'zoning',
        sourceUrl: 'Tính trong trình duyệt từ NASA GIBS + Open-Meteo',
        date: '',
        period: `${result.year} · lưới ${result.grid.cols}×${result.grid.rows}`,
        opacity: 80,
        visible: true,
        errors: 0,
        featureCount: data.features.length,
        featureLabel: 'ô lưới',
        temporalEnabled: false,
        blendMode: 'normal',
        verticalDatum: 'Cao độ EGM2008 (Copernicus DEM)',
        crs: 'EPSG:4326',
        layer: null,
        analysisMetadata: {
            method: 'Phân vùng theo quy tắc trên lưới; giá trị đọc từ pixel GIBS qua colormap',
            sourceName: Object.entries(result.sampled.layers).map(([key, layer]) => `${SAMPLE_LAYERS[key].label} ${layer.date}`).join('; '),
            createdAt: result.createdAt,
            limitations: 'Ô lưới mang giá trị đa số (lớp phủ) hoặc trung bình (giá trị liên tục) của 9 điểm mẫu; DSM gồm cây và nhà; ranh giới chỉ là sàng lọc.'
        }
    };
    configureEnvironmentalPane(config);
    config.sourceData = data;
    config.layer = makeEnvironmentalGeoJsonLayer(data, 'landcover', null, config.paneName);
    config.bounds = config.layer.getBounds();
    registerEnvironmentalLayer(config);
    window.LayerManager.setOpacity(config.id, 80);
}

function fmtKm2(value) {
    return value.toLocaleString('vi-VN', { maximumFractionDigits: value < 10 ? 2 : 1 });
}

function renderZoningResult(result) {
    const box = document.getElementById('zoning-result');
    if (!box) return;
    box.replaceChildren();
    const { totals, insideKm2 } = summarizeZones(result.grid, result.classified);

    const meta = document.createElement('p');
    meta.className = 'monitor-method';
    const layerDates = Object.entries(result.sampled.layers).map(([key, layer]) => `${SAMPLE_LAYERS[key].label}: ${layer.date}${layer.snapped ? ' (đã chuyển về ngày có dữ liệu)' : ''}`);
    meta.textContent = `${result.extent.label} · ${result.insideCount} ô · ${fmtKm2(insideKm2)} km² · ô ≈ ${result.grid.cellKmX.toFixed(1)}×${result.grid.cellKmY.toFixed(1)} km · zoom tile ${result.sampled.zoom}. Dữ liệu: ${layerDates.join('; ')}${result.demInfo ? `; DSM ${result.demInfo.batchCount - result.demInfo.failedBatches}/${result.demInfo.batchCount} lô thành công` : ''}.`;
    box.appendChild(meta);

    const table = document.createElement('table');
    table.className = 'zone-table';
    const head = document.createElement('tr');
    ['Vùng', 'km²', '%', ...(result.change ? [`Δ so với ${result.change.yearB}`] : [])].forEach(text => {
        const th = document.createElement('th');
        th.textContent = text;
        head.appendChild(th);
    });
    table.appendChild(head);
    const totalsB = result.change ? summarizeZones(result.grid, result.change.classified).totals : null;
    ZONES.forEach(zone => {
        const bucket = totals.get(zone.code);
        const bucketB = totalsB?.get(zone.code);
        if (!bucket.cells && !(bucketB && bucketB.cells)) return;
        const row = document.createElement('tr');
        const name = document.createElement('td');
        const swatch = document.createElement('i');
        swatch.className = 'cat-swatch';
        swatch.style.setProperty('--cat-color', zone.color);
        name.append(swatch, document.createTextNode(` ${zone.name}`));
        const km = document.createElement('td');
        km.textContent = fmtKm2(bucket.km2);
        const pct = document.createElement('td');
        pct.textContent = insideKm2 ? `${(bucket.km2 / insideKm2 * 100).toFixed(1)}` : '0';
        row.append(name, km, pct);
        if (result.change) {
            const delta = document.createElement('td');
            const diff = bucket.km2 - bucketB.km2;
            delta.textContent = `${diff >= 0 ? '+' : ''}${fmtKm2(diff)}`;
            delta.className = diff > 0 ? 'is-up' : diff < 0 ? 'is-down' : '';
            row.appendChild(delta);
        }
        table.appendChild(row);
    });
    box.appendChild(table);

    // Layer usefulness
    const usefulTitle = document.createElement('h4');
    usefulTitle.className = 'zoning-subtitle';
    usefulTitle.textContent = 'Lớp nào quyết định kết quả?';
    box.appendChild(usefulTitle);
    const useful = document.createElement('table');
    useful.className = 'zone-table';
    const uh = document.createElement('tr');
    ['Lớp', 'Pixel hợp lệ', 'Quyết định trực tiếp', 'Đổi vùng nếu bỏ lớp'].forEach(text => {
        const th = document.createElement('th');
        th.textContent = text;
        uh.appendChild(th);
    });
    useful.appendChild(uh);
    const ranking = [];
    const addRow = (key, validText, decisiveCount, contribution) => {
        const row = document.createElement('tr');
        const cells = [
            `${ZONING_INPUTS[key].label}`,
            validText,
            `${((decisiveCount || 0) / result.insideCount * 100).toFixed(1)}%`,
            contribution ? `${(contribution.share * 100).toFixed(1)}% · ${fmtKm2(contribution.changedKm2)} km²` : key === 'igbp' ? 'nền bắt buộc' : 'chỉ gắn cờ'
        ];
        cells.forEach(text => {
            const td = document.createElement('td');
            td.textContent = text;
            row.appendChild(td);
        });
        useful.appendChild(row);
        if (contribution) ranking.push({ key, share: contribution.share, km2: contribution.changedKm2 });
    };
    Object.entries(result.sampled.layers).forEach(([key, layer]) => {
        const total = layer.counts.ok + layer.counts.nodata + layer.counts.unmatched + layer.counts.missingTile;
        const validText = total ? `${(layer.counts.ok / total * 100).toFixed(1)}%${layer.counts.unmatched ? ` · ${layer.counts.unmatched} pixel lệch bảng màu` : ''}${layer.counts.missingTile ? ` · ${layer.failures.length} tile lỗi` : ''}` : '—';
        addRow(key, validText, result.decisive[key], result.contribution[key]);
    });
    if (result.use.dem && result.dem) {
        const valid = result.dem.filter(Number.isFinite).length;
        addRow('dem', `${(valid / result.insideCount * 100).toFixed(1)}%`, result.decisive.dem, result.contribution.dem);
    }
    box.appendChild(useful);
    ranking.sort((a, b) => b.share - a.share);
    const rankNote = document.createElement('p');
    rankNote.className = 'workspace-status';
    rankNote.textContent = ranking.length
        ? `Sau lớp phủ IGBP, lớp làm thay đổi kết quả nhiều nhất là ${ZONING_INPUTS[ranking[0].key].label} (${(ranking[0].share * 100).toFixed(1)}% số ô). ${ranking.filter(item => item.share < 0.005).map(item => ZONING_INPUTS[item.key].label).join(', ') || ''}${ranking.some(item => item.share < 0.005) ? ' gần như không đổi kết quả ở khu vực này, có thể tắt để chạy nhanh hơn.' : ''}`
        : 'Chỉ dùng lớp phủ IGBP; bật thêm DEM/NDVI/dân số để so sánh đóng góp.';
    box.appendChild(rankNote);

    // Priority areas
    const priority = [];
    const z = code => totals.get(code);
    if (z(3).km2) priority.push(`Vùng thấp ven biển: ${fmtKm2(z(3).km2)} km² có DSM < ${result.th.lowland} m và cách mặt nước ≤ ${result.th.coastKm} km. ${ZONE_BY_CODE[3].advice}`);
    if (z(2).km2) priority.push(`Đất ngập nước / bãi triều: ${fmtKm2(z(2).km2)} km². ${ZONE_BY_CODE[2].advice}`);
    if (z(9).km2) priority.push(`Đất trống / suy thoái: ${fmtKm2(z(9).km2)} km². ${ZONE_BY_CODE[9].advice}`);
    if (z(5).km2) priority.push(`Rừng đầu nguồn: ${fmtKm2(z(5).km2)} km² (rừng ở cao độ ≥ ${result.th.upland} m). ${ZONE_BY_CODE[5].advice}`);
    const urbanLow = result.classified.filter(item => item && item.zone === 4 && Number.isFinite(item.data.dem) && item.data.dem < result.th.lowland).length;
    if (urbanLow) priority.push(`${urbanLow} ô đô thị nằm thấp hơn ${result.th.lowland} m: kiểm tra thoát nước và nguy cơ ngập.`);
    const hot = result.classified.filter(item => item && Number.isFinite(item.data.lst) && item.data.lst >= result.th.hotLst).length;
    if (hot) priority.push(`${hot} ô có nhiệt độ bề mặt tháng ${result.month} ≥ ${result.th.hotLst} °C.`);
    if (priority.length) box.appendChild(conclusionBlock('Khu vực cần ưu tiên (sàng lọc)', priority, 'is-screening'));

    if (result.change) {
        const transitions = [...result.change.matrix.entries()]
            .map(([key, km2]) => ({ from: Number(key.split('>')[0]), to: Number(key.split('>')[1]), km2 }))
            .filter(item => item.from !== item.to && item.km2 > 0)
            .sort((a, b) => b.km2 - a.km2)
            .slice(0, 6)
            .map(item => `${ZONE_BY_CODE[item.from].name} → ${ZONE_BY_CODE[item.to].name}: ${fmtKm2(item.km2)} km²`);
        box.appendChild(conclusionBlock(`Biến động ${result.change.yearB} → ${result.year} (${fmtKm2(result.change.changedKm2)} km² đổi vùng)`,
            transitions.length ? transitions : ['Không có ô nào đổi vùng.'], 'is-computed'));
    }

    const rules = document.createElement('details');
    rules.className = 'environment-sources';
    const rulesSummary = document.createElement('summary');
    rulesSummary.textContent = 'Quy tắc phân vùng đã dùng';
    const list = document.createElement('ol');
    list.className = 'zoning-rules';
    [
        'IGBP 17 → Mặt nước; IGBP 11 → Đất ngập nước.',
        `DSM < ${result.th.lowland} m và cách mặt nước ≤ ${result.th.coastKm} km → Vùng thấp ven biển.`,
        `IGBP 13 hoặc mật độ ≥ ${result.th.urbanDensity} người/km² → Đô thị / dân cư.`,
        `IGBP 1–5, hoặc IGBP 8 có NDVI ≥ ${result.th.forestNdvi} → Rừng; nếu DSM ≥ ${result.th.upland} m → Rừng đầu nguồn.`,
        `IGBP 16, hoặc đất có NDVI < ${result.th.bareNdvi} → Đất trống / suy thoái.`,
        'IGBP 12, 14 → Nông nghiệp; IGBP 6–10 → Cây bụi / đồng cỏ / savan.',
        'Mỗi ô lấy 9 điểm mẫu: lớp phủ theo đa số, giá trị liên tục theo trung bình. Khoảng cách tới mặt nước tính trên lưới (8 hướng).'
    ].forEach(text => {
        const li = document.createElement('li');
        li.textContent = text;
        list.appendChild(li);
    });
    rules.append(rulesSummary, list);
    box.appendChild(rules);

    const actions = document.createElement('div');
    actions.className = 'workspace-button-row';
    const exportGeo = document.createElement('button');
    exportGeo.type = 'button';
    exportGeo.className = 'environment-small-btn';
    exportGeo.textContent = 'Xuất lưới GeoJSON';
    exportGeo.addEventListener('click', () => downloadText(`phan-vung-${result.year}.geojson`, JSON.stringify(zoningFeatureCollection(result)), 'application/geo+json'));
    const exportCsv = document.createElement('button');
    exportCsv.type = 'button';
    exportCsv.className = 'environment-small-btn';
    exportCsv.textContent = 'Xuất bảng diện tích CSV';
    exportCsv.addEventListener('click', () => {
        const rows = [['Vùng', 'Diện tích (km²)', 'Tỷ lệ (%)']];
        ZONES.forEach(zone => {
            const bucket = totals.get(zone.code);
            if (bucket.cells) rows.push([zone.name, bucket.km2.toFixed(3), (bucket.km2 / insideKm2 * 100).toFixed(2)]);
        });
        downloadText(`dien-tich-vung-${result.year}.csv`, toCsv(rows), 'text/csv');
    });
    actions.append(exportGeo, exportCsv);
    box.appendChild(actions);
    updateZonalSourceOptions();
}

function toCsv(rows) {
    return '﻿' + rows.map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\r\n');
}

function downloadText(filename, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function zoningConclusionLines() {
    const result = zoningState.result;
    if (!result) return [];
    const { totals, insideKm2 } = summarizeZones(result.grid, result.classified);
    const ranked = ZONES.filter(zone => zone.code)
        .map(zone => ({ zone, km2: totals.get(zone.code).km2 }))
        .filter(item => item.km2 > 0)
        .sort((a, b) => b.km2 - a.km2);
    const lines = [`Phân vùng ${result.year} (${result.extent.label}, ${fmtKm2(insideKm2)} km²): ${ranked.slice(0, 3).map(item => `${item.zone.name} ${(item.km2 / insideKm2 * 100).toFixed(0)}%`).join(', ')}.`];
    const lowland = totals.get(3).km2;
    if (lowland) lines.push(`Vùng thấp ven biển dễ ngập: ${fmtKm2(lowland)} km² (${(lowland / insideKm2 * 100).toFixed(1)}%).`);
    const contributions = Object.entries(result.contribution).sort((a, b) => b[1].share - a[1].share);
    if (contributions.length) {
        const [key, value] = contributions[0];
        lines.push(`Lớp bổ trợ quan trọng nhất cho khu vực này: ${ZONING_INPUTS[key].label} (bỏ lớp này thì ${(value.share * 100).toFixed(1)}% số ô đổi vùng).`);
    }
    if (result.change) lines.push(`${fmtKm2(result.change.changedKm2)} km² đổi vùng giữa ${result.change.yearB} và ${result.year}.`);
    return lines;
}

/* Per-polygon (e.g. commune boundaries) zone statistics */
function polygonLayers() {
    return environmentalOverlays.filter(config => config.type === 'geojson' && config.source !== 'zoning' && config.sourceData &&
        getGeoJsonFeatures(config.sourceData).some(feature => ['Polygon', 'MultiPolygon'].includes(feature.geometry?.type)));
}

function updateZonalSourceOptions() {
    const select = document.getElementById('zonal-source');
    if (!select) return;
    const previous = select.value;
    select.replaceChildren();
    const layers = polygonLayers();
    if (!layers.length) {
        const option = document.createElement('option');
        option.value = '';
        option.textContent = 'Nhập ranh giới xã/phường (Polygon) trước';
        select.appendChild(option);
    }
    layers.forEach(config => {
        const option = document.createElement('option');
        option.value = String(config.id);
        option.textContent = config.name;
        select.appendChild(option);
    });
    if (layers.some(config => String(config.id) === previous)) select.value = previous;
    const zoneSelect = document.getElementById('zonal-sort');
    if (zoneSelect && !zoneSelect.options.length) {
        ZONES.filter(zone => zone.code).forEach(zone => {
            const option = document.createElement('option');
            option.value = String(zone.code);
            option.textContent = `Xếp theo: ${zone.name}`;
            zoneSelect.appendChild(option);
        });
        zoneSelect.value = '3';
    }
}

window.runZonalStatistics = function() {
    const box = document.getElementById('zonal-result');
    const result = zoningState.result;
    if (!box) return;
    box.replaceChildren();
    const say = text => { const p = document.createElement('p'); p.className = 'workspace-status'; p.textContent = text; box.appendChild(p); };
    if (!result) return say('Chạy phân vùng trước.');
    const config = environmentalOverlays.find(item => String(item.id) === document.getElementById('zonal-source')?.value);
    if (!config) return say('Chọn một lớp polygon.');
    const sortZone = Number(document.getElementById('zonal-sort')?.value || 3);
    const features = getGeoJsonFeatures(config.sourceData).filter(feature => ['Polygon', 'MultiPolygon'].includes(feature.geometry?.type));
    const rows = features.map((feature, index) => {
        const zones = new Map();
        let total = 0;
        result.classified.forEach((item, cellIndex) => {
            if (!item) return;
            const cell = result.grid.cells[cellIndex];
            if (!pointInAoi([cell.lng, cell.lat], feature.geometry)) return;
            zones.set(item.zone, (zones.get(item.zone) || 0) + cell.areaKm2);
            total += cell.areaKm2;
        });
        return { label: getPolygonFeatureLabel(feature, index), zones, total };
    }).filter(row => row.total > 0);
    if (!rows.length) return say('Không có tâm ô lưới nào rơi vào các polygon. Tăng số ô hoặc kiểm tra phạm vi.');
    rows.sort((a, b) => (b.zones.get(sortZone) || 0) / b.total - (a.zones.get(sortZone) || 0) / a.total);
    const table = document.createElement('table');
    table.className = 'zone-table';
    const head = document.createElement('tr');
    ['Đơn vị', 'km² phân tích', `% ${ZONE_BY_CODE[sortZone].name}`, 'Vùng chiếm nhiều nhất'].forEach(text => {
        const th = document.createElement('th');
        th.textContent = text;
        head.appendChild(th);
    });
    table.appendChild(head);
    rows.slice(0, 60).forEach(row => {
        const top = [...row.zones.entries()].sort((a, b) => b[1] - a[1])[0];
        const tr = document.createElement('tr');
        [row.label, fmtKm2(row.total), `${((row.zones.get(sortZone) || 0) / row.total * 100).toFixed(1)}`, `${ZONE_BY_CODE[top[0]].name} (${(top[1] / row.total * 100).toFixed(0)}%)`].forEach(text => {
            const td = document.createElement('td');
            td.textContent = text;
            tr.appendChild(td);
        });
        table.appendChild(tr);
    });
    box.appendChild(table);
    say(`Tính theo tâm ô lưới (ô ≈ ${result.grid.cellKmX.toFixed(1)} km): đơn vị nhỏ hơn vài ô sẽ có sai số lớn.`);
    const exportButton = document.createElement('button');
    exportButton.type = 'button';
    exportButton.className = 'environment-small-btn';
    exportButton.textContent = 'Xuất CSV theo đơn vị';
    exportButton.addEventListener('click', () => {
        const header = ['Đơn vị', 'km² phân tích', ...ZONES.map(zone => `${zone.name} (km²)`)];
        const csvRows = [header, ...rows.map(row => [row.label, row.total.toFixed(3), ...ZONES.map(zone => (row.zones.get(zone.code) || 0).toFixed(3))])];
        downloadText(`thong-ke-vung-theo-don-vi-${result.year}.csv`, toCsv(csvRows), 'text/csv');
    });
    box.appendChild(exportButton);
};

/* ---------- 4a. VN-2000 coordinate conversion ---------- */
const VN2000_TOWGS84 = '-191.90441429,-39.30318279,-111.45032835,-0.00928836,0.01975479,-0.00427372,0.252906278';
/* Central meridians, Thông tư 973/2001/TT-TCĐC (provinces as of 2001), read from caselaw.vn on 2026-10-13. */
const VN2000_MERIDIANS = [
    ['Lai Châu', 103, 0], ['Sơn La', 104, 0], ['Kiên Giang', 104, 30], ['Cà Mau', 104, 30], ['Lào Cai', 104, 45], ['Yên Bái', 104, 45], ['Nghệ An', 104, 45], ['Phú Thọ', 104, 45], ['An Giang', 104, 45],
    ['Thanh Hoá', 105, 0], ['Vĩnh Phúc', 105, 0], ['Hà Tây', 105, 0], ['Đồng Tháp', 105, 0], ['Cần Thơ', 105, 0], ['Bạc Liêu', 105, 0], ['Hà Nội', 105, 0], ['Ninh Bình', 105, 0], ['Hà Nam', 105, 0],
    ['Hà Giang', 105, 30], ['Hải Dương', 105, 30], ['Hà Tĩnh', 105, 30], ['Bắc Ninh', 105, 30], ['Hưng Yên', 105, 30], ['Thái Bình', 105, 30], ['Nam Định', 105, 30], ['Tây Ninh', 105, 30], ['Vĩnh Long', 105, 30], ['Sóc Trăng', 105, 30], ['Trà Vinh', 105, 30],
    ['Cao Bằng', 105, 45], ['Long An', 105, 45], ['Tiền Giang', 105, 45], ['Bến Tre', 105, 45], ['Hải Phòng', 105, 45], ['TP. Hồ Chí Minh', 105, 45], ['Bình Dương', 105, 45],
    ['Tuyên Quang', 106, 0], ['Hoà Bình', 106, 0], ['Quảng Bình', 106, 0], ['Quảng Trị', 106, 15], ['Bình Phước', 106, 15], ['Bắc Kạn', 106, 30], ['Thái Nguyên', 106, 30],
    ['Bắc Giang', 107, 0], ['Thừa Thiên Huế', 107, 0], ['Lạng Sơn', 107, 15], ['Kon Tum', 107, 30], ['Quảng Ninh', 107, 45], ['Đồng Nai', 107, 45], ['Bà Rịa - Vũng Tàu', 107, 45], ['Quảng Nam', 107, 45], ['Lâm Đồng', 107, 45], ['Đà Nẵng', 107, 45],
    ['Quảng Ngãi', 108, 0], ['Ninh Thuận', 108, 15], ['Khánh Hoà', 108, 15], ['Bình Định', 108, 15], ['Đắk Lắk', 108, 30], ['Phú Yên', 108, 30], ['Gia Lai', 108, 30], ['Bình Thuận', 108, 30]
];

function vn2000Definition(lon0, zoneWidth) {
    const k = zoneWidth === 6 ? 0.9996 : 0.9999;
    return { k, def: `+proj=tmerc +lat_0=0 +lon_0=${lon0} +k=${k} +x_0=500000 +y_0=0 +ellps=WGS84 +towgs84=${VN2000_TOWGS84} +units=m +no_defs` };
}

function currentVn2000Setup() {
    const width = Number(document.getElementById('coord-zone-width')?.value || 3);
    let lon0;
    if (width === 6) {
        lon0 = Number(document.getElementById('coord-utm-zone')?.value || 49) === 48 ? 105 : 111;
    } else {
        const custom = document.getElementById('coord-meridian')?.value;
        if (custom === 'custom') {
            const deg = Number(document.getElementById('coord-meridian-deg')?.value);
            const min = Number(document.getElementById('coord-meridian-min')?.value || 0);
            lon0 = deg + min / 60;
        } else {
            lon0 = Number(custom || 108.25);
        }
    }
    if (!Number.isFinite(lon0) || lon0 < 100 || lon0 > 120) throw new Error('Kinh tuyến trục không hợp lệ (100°–120°E).');
    return { width, lon0, ...vn2000Definition(lon0, width) };
}

function formatMeridian(lon0) {
    const deg = Math.floor(lon0 + 1e-9);
    const min = Math.round((lon0 - deg) * 60);
    return `${deg}°${String(min).padStart(2, '0')}′`;
}

function parseDms(text) {
    const value = String(text).trim().replace(',', '.');
    if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
    const match = value.match(/^(-?\d+)[°\s]+(\d+(?:\.\d+)?)?['′\s]*(\d+(?:\.\d+)?)?["″\s]*([NSEWnsew])?$/);
    if (!match) return NaN;
    const [, d, m = '0', s = '0', hemi] = match;
    let decimal = Math.abs(Number(d)) + Number(m) / 60 + Number(s) / 3600;
    if (Number(d) < 0 || /[SWsw]/.test(hemi || '')) decimal = -decimal;
    return decimal;
}

function wgsToVn2000(lat, lng, setup = currentVn2000Setup()) {
    const [easting, northing] = proj4('EPSG:4326', setup.def, [lng, lat]);
    return { x: northing, y: easting };
}

function vn2000ToWgs(x, y, setup = currentVn2000Setup()) {
    const [lng, lat] = proj4(setup.def, 'EPSG:4326', [y, x]);
    return { lat, lng };
}

let coordMarker = null;
window.convertCoordinates = function() {
    const out = document.getElementById('coord-output');
    if (!out) return;
    out.replaceChildren();
    try {
        const setup = currentVn2000Setup();
        const mode = document.getElementById('coord-mode')?.value || 'wgs2vn';
        const lines = (document.getElementById('coord-input')?.value || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
        if (!lines.length) throw new Error('Nhập ít nhất một dòng tọa độ.');
        if (lines.length > 500) throw new Error('Tối đa 500 dòng mỗi lần.');
        const table = document.createElement('table');
        table.className = 'zone-table coord-table';
        const head = document.createElement('tr');
        (mode === 'wgs2vn' ? ['#', 'Vĩ độ', 'Kinh độ', 'X (Bắc, m)', 'Y (Đông, m)'] : ['#', 'X (Bắc, m)', 'Y (Đông, m)', 'Vĩ độ', 'Kinh độ']).forEach(text => {
            const th = document.createElement('th');
            th.textContent = text;
            head.appendChild(th);
        });
        table.appendChild(head);
        const results = [];
        lines.forEach((line, index) => {
            const parts = line.split(/[;,\t]|\s{2,}/).map(part => part.trim()).filter(Boolean);
            const row = document.createElement('tr');
            let cells;
            if (parts.length < 2) {
                cells = [index + 1, line, '—', 'Dòng không đủ 2 giá trị', ''];
            } else if (mode === 'wgs2vn') {
                const lat = parseDms(parts[0]);
                const lng = parseDms(parts[1]);
                if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
                    cells = [index + 1, parts[0], parts[1], 'Không đọc được', ''];
                } else {
                    const r = wgsToVn2000(lat, lng, setup);
                    results.push({ lat, lng, x: r.x, y: r.y });
                    cells = [index + 1, lat.toFixed(7), lng.toFixed(7), r.x.toFixed(3), r.y.toFixed(3)];
                }
            } else {
                const x = Number(parts[0].replace(',', '.'));
                const y = Number(parts[1].replace(',', '.'));
                if (!Number.isFinite(x) || !Number.isFinite(y)) {
                    cells = [index + 1, parts[0], parts[1], 'Không đọc được', ''];
                } else {
                    const r = vn2000ToWgs(x, y, setup);
                    results.push({ lat: r.lat, lng: r.lng, x, y });
                    cells = [index + 1, x.toFixed(3), y.toFixed(3), r.lat.toFixed(7), r.lng.toFixed(7)];
                }
            }
            cells.forEach(text => {
                const td = document.createElement('td');
                td.textContent = String(text);
                row.appendChild(td);
            });
            table.appendChild(row);
        });
        const note = document.createElement('p');
        note.className = 'monitor-method';
        note.textContent = `VN-2000, múi ${setup.width}°, kinh tuyến trục ${formatMeridian(setup.lon0)}, k₀ = ${setup.k}, false easting 500.000 m, 7 tham số towgs84 theo EPSG. X là tọa độ Bắc, Y là tọa độ Đông (quy ước bản đồ Việt Nam).`;
        out.append(table, note);
        if (results.length) {
            if (coordMarker) map.removeLayer(coordMarker);
            coordMarker = L.layerGroup(results.map(item => L.circleMarker([item.lat, item.lng], { radius: 6, color: '#0b3b4a', weight: 2, fillColor: '#e0a23b', fillOpacity: 0.95 })
                .bindTooltip(`X ${item.x.toFixed(2)} · Y ${item.y.toFixed(2)}`))).addTo(map);
            if (results.length === 1) map.setView([results[0].lat, results[0].lng], Math.max(map.getZoom(), 13));
            else map.fitBounds(L.latLngBounds(results.map(item => [item.lat, item.lng])), { padding: [40, 40] });
            const exportButton = document.createElement('button');
            exportButton.type = 'button';
            exportButton.className = 'environment-small-btn';
            exportButton.textContent = 'Xuất CSV';
            exportButton.addEventListener('click', () => downloadText('chuyen-toa-do-vn2000.csv', toCsv([['Vĩ độ', 'Kinh độ', 'X (Bắc)', 'Y (Đông)', 'Kinh tuyến trục', 'Múi'],
                ...results.map(item => [item.lat.toFixed(8), item.lng.toFixed(8), item.x.toFixed(3), item.y.toFixed(3), formatMeridian(setup.lon0), `${setup.width}°`])]), 'text/csv'));
            out.appendChild(exportButton);
        }
    } catch (error) {
        const p = document.createElement('p');
        p.className = 'environment-status is-error';
        p.textContent = error.message || String(error);
        out.appendChild(p);
    }
};

window.startCoordPick = function() {
    mapToolState.coordPick = true;
    document.getElementById('map')?.classList.add('is-picking');
    showToast('Bấm một điểm trên bản đồ để lấy tọa độ.');
};

function updateCoordFormVisibility() {
    const width = Number(document.getElementById('coord-zone-width')?.value || 3);
    const meridian = document.getElementById('coord-meridian')?.value;
    const tm3 = document.getElementById('coord-tm3-fields');
    const utm = document.getElementById('coord-utm-fields');
    const custom = document.getElementById('coord-custom-fields');
    if (tm3) tm3.hidden = width !== 3;
    if (utm) utm.hidden = width !== 6;
    if (custom) custom.hidden = width !== 3 || meridian !== 'custom';
    const mode = document.getElementById('coord-mode')?.value;
    const input = document.getElementById('coord-input');
    if (input) input.placeholder = mode === 'vn2wgs' ? 'X (Bắc), Y (Đông) mỗi dòng, ví dụ:\n1522762.123, 589012.456' : 'Vĩ độ, Kinh độ mỗi dòng (thập phân hoặc độ phút giây), ví dụ:\n13.767, 109.25\n13°46\'01"N, 109°15\'00"E';
}

/* ---------- 4b. Identify panel ---------- */
let identifyMarker = null;
let identifyToken = 0;

window.closeIdentify = function() {
    const panel = document.getElementById('identify-panel');
    if (panel) panel.hidden = true;
    if (identifyMarker) { map.removeLayer(identifyMarker); identifyMarker = null; }
};

function identifyRow(container, label, value, source) {
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = value;
    if (source) {
        const small = document.createElement('small');
        small.textContent = source;
        dd.appendChild(small);
    }
    container.append(dt, dd);
    return dd;
}

async function decodeAtPoint(decoderKey, layerId, date, latlng, tms, zoom) {
    const world = lngLatToWorldPixel(latlng.lng, latlng.lat, zoom);
    const tile = await fetchTilePixels(gibsTileUrl(layerId, date, tms, zoom, Math.floor(world.x / 256), Math.floor(world.y / 256)));
    const result = decodePixel(decoderKey, tile.data, ((Math.floor(world.y) % 256) * tile.width + (Math.floor(world.x) % 256)) * 4);
    return result;
}

const identifyState = { latlng: null, zone: null };
async function showIdentify(latlng) {
    const panel = document.getElementById('identify-panel');
    const body = document.getElementById('identify-body');
    if (!panel || !body) return;
    const token = ++identifyToken;
    panel.hidden = false;
    body.replaceChildren();
    if (identifyMarker) map.removeLayer(identifyMarker);
    identifyMarker = L.circleMarker(latlng, { radius: 7, color: '#0b3b4a', weight: 2.5, fillColor: '#ffffff', fillOpacity: 1 }).addTo(map);
    // Coordinates side by side (WGS 84 | VN-2000), the way national GIS portals show a picked point
    const coords = document.createElement('div');
    coords.className = 'identify-coords';
    const coordColumn = (title, main, sub) => {
        const column = document.createElement('div');
        const heading = document.createElement('span');
        heading.className = 'identify-coords-title';
        heading.textContent = title;
        const value = document.createElement('strong');
        value.textContent = main;
        const note = document.createElement('small');
        note.textContent = sub;
        column.append(heading, value, note);
        coords.appendChild(column);
    };
    coordColumn('WGS 84', `${latlng.lat.toFixed(6)}\n${latlng.lng.toFixed(6)}`, `${formatDms(latlng.lat, 'N', 'S')} ${formatDms(latlng.lng, 'E', 'W')}`);
    try {
        const setup = currentVn2000Setup();
        const tm = wgsToVn2000(latlng.lat, latlng.lng, setup);
        coordColumn(`VN-2000 · múi ${setup.width}°`, `X ${tm.x.toFixed(2)}\nY ${tm.y.toFixed(2)}`, `KTT ${formatMeridian(setup.lon0)}, k₀ ${setup.k}`);
    } catch (error) {
        coordColumn('VN-2000', '—', error.message);
    }
    body.appendChild(coords);
    const dl = document.createElement('dl');
    dl.className = 'monitor-facts identify-facts';
    body.appendChild(dl);
    identifyState.latlng = latlng;
    identifyState.zone = null;
    const elevationCell = identifyRow(dl, 'Cao độ DSM', 'Đang lấy…', 'Copernicus GLO-90 · EGM2008 · gồm cây/nhà');
    const zoningLayer = zoningState.result;
    if (zoningLayer) {
        const index = zoningLayer.classified.findIndex((item, cellIndex) => {
            const cell = zoningLayer.grid.cells[cellIndex];
            return item && latlng.lat >= cell.south && latlng.lat <= cell.north && latlng.lng >= cell.west && latlng.lng <= cell.east;
        });
        if (index >= 0) {
            const item = zoningLayer.classified[index];
            identifyRow(dl, 'Vùng môi trường', ZONE_BY_CODE[item.zone].name, `Phân vùng ${zoningLayer.year} · quyết định bởi ${item.by.map(key => ZONING_INPUTS[key]?.label || key).join(' + ') || '—'}`);
            identifyState.zone = item.zone;
        }
    }
    const visibleDecodable = environmentalOverlays.filter(config => config.visible && DECODABLE_CATALOG[config.catalogKey] && config.layerName);
    const pending = visibleDecodable.map(async config => {
        const key = DECODABLE_CATALOG[config.catalogKey];
        const spec = SAMPLE_LAYERS[key];
        const cell = identifyRow(dl, spec.label, 'Đang đọc pixel…', config.date || '');
        try {
            const date = key === 'gpw' ? 'default' : config.date;
            const result = await decodeAtPoint(spec.decoder, config.layerName, date, latlng, spec.tms, spec.maxZoom);
            if (token !== identifyToken) return;
            cell.firstChild.textContent = result.status !== 'ok'
                ? (result.status === 'nodata' ? 'Không có dữ liệu (mây/biển/ngoài phạm vi)' : 'Màu không khớp bảng màu')
                : key === 'igbp'
                    ? `${result.value} · ${IGBP_CLASSES[result.value] || ''}`
                    : `${result.value.toFixed(key === 'ndvi' ? 3 : 1)}${spec.unit ? ` ${spec.unit}` : ''}`;
        } catch (error) {
            if (token === identifyToken) cell.firstChild.textContent = `Không đọc được tile (${error.message})`;
        }
    });
    const nearest = PSMSL_STATIONS.map(station => ({ station, km: haversineKm(latlng, station) })).sort((a, b) => a.km - b.km)[0];
    identifyRow(dl, 'Trạm triều gần nhất', `${nearest.station.name} · ${nearest.km.toFixed(1)} km`, 'PSMSL');
    if (typeof renderIdentifyActions === 'function') renderIdentifyActions(body, latlng);
    const placeCell = identifyRow(dl, 'Địa danh', 'Đang tra…', 'OpenStreetMap Nominatim · tên hành chính hiện hành');
    pending.push((async () => {
        try {
            const response = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&accept-language=vi&lat=${latlng.lat.toFixed(6)}&lon=${latlng.lng.toFixed(6)}`);
            const data = response.ok ? await response.json() : null;
            if (token === identifyToken) placeCell.firstChild.textContent = data && data.display_name ? data.display_name.split(',').slice(0, 4).join(',') : 'Không có tên (biển hoặc ngoài dữ liệu OSM)';
        } catch (error) {
            if (token === identifyToken) placeCell.firstChild.textContent = 'Không tra được';
        }
    })());
    try {
        const elevation = await fetchElevation(latlng);
        if (token === identifyToken) elevationCell.firstChild.textContent = describeElevation(elevation);
    } catch (error) {
        if (token === identifyToken) elevationCell.firstChild.textContent = 'Không lấy được';
    }
    await Promise.allSettled(pending);
}

/* ---------- 4c. Terrain profile ---------- */
const profileState = { points: [], line: null, markers: [] };

window.startTerrainProfile = function() {
    clearTerrainProfile(false);
    mapToolState.profile = true;
    document.getElementById('map')?.classList.add('is-picking');
    const button = document.getElementById('profile-finish');
    if (button) button.disabled = false;
    showToast('Bấm lần lượt các điểm của tuyến cắt, rồi bấm “Vẽ mặt cắt”.');
    renderProfileStatus();
};

function renderProfileStatus(text) {
    const status = document.getElementById('profile-status');
    if (status) status.textContent = text || (mapToolState.profile ? `Đã chọn ${profileState.points.length} điểm.` : '');
}

function addProfilePoint(latlng) {
    profileState.points.push(latlng);
    profileState.markers.push(L.circleMarker(latlng, { radius: 5, color: '#0b3b4a', weight: 2, fillColor: '#e0a23b', fillOpacity: 1 }).addTo(map));
    if (profileState.line) map.removeLayer(profileState.line);
    profileState.line = L.polyline(profileState.points, { color: '#0b3b4a', weight: 3, dashArray: '6 4' }).addTo(map);
    renderProfileStatus();
}

window.clearTerrainProfile = function(resetChart = true) {
    profileState.markers.forEach(marker => map.removeLayer(marker));
    if (profileState.line) map.removeLayer(profileState.line);
    profileState.points = [];
    profileState.markers = [];
    profileState.line = null;
    mapToolState.profile = false;
    document.getElementById('map')?.classList.remove('is-picking');
    if (resetChart) {
        const chart = document.getElementById('profile-chart');
        if (chart) chart.replaceChildren();
        renderProfileStatus('');
    }
};

function interpolateAlong(points, count) {
    const segments = [];
    let total = 0;
    for (let index = 1; index < points.length; index += 1) {
        const km = haversineKm(points[index - 1], points[index]);
        segments.push({ from: points[index - 1], to: points[index], start: total, km });
        total += km;
    }
    const samples = [];
    for (let i = 0; i < count; i += 1) {
        const target = total * i / (count - 1);
        const segment = segments.find(item => target <= item.start + item.km + 1e-9) || segments[segments.length - 1];
        const t = segment.km ? (target - segment.start) / segment.km : 0;
        samples.push({ lat: segment.from.lat + (segment.to.lat - segment.from.lat) * t, lng: segment.from.lng + (segment.to.lng - segment.from.lng) * t, km: target });
    }
    return { samples, total };
}

window.finishTerrainProfile = async function() {
    if (profileState.points.length < 2) {
        renderProfileStatus('Cần ít nhất 2 điểm.');
        return;
    }
    mapToolState.profile = false;
    document.getElementById('map')?.classList.remove('is-picking');
    const button = document.getElementById('profile-finish');
    if (button) button.disabled = true;
    const { samples, total } = interpolateAlong(profileState.points, 100);
    renderProfileStatus(`Đang lấy cao độ 100 điểm trên tuyến ${total.toFixed(2)} km…`);
    const elevation = await fetchElevations(samples);
    const values = elevation.values;
    const valid = samples.map((sample, index) => ({ ...sample, h: values[index] })).filter(item => Number.isFinite(item.h));
    if (valid.length < 2) {
        renderProfileStatus('Không lấy được cao độ (mạng hoặc Open-Meteo).');
        return;
    }
    let maxSlope = 0;
    let slopeIndex = 1;
    let gain = 0;
    let loss = 0;
    for (let index = 1; index < valid.length; index += 1) {
        const dh = valid[index].h - valid[index - 1].h;
        const dx = (valid[index].km - valid[index - 1].km) * 1000;
        if (dx > 0 && Math.abs(dh) / dx * 100 > maxSlope) { maxSlope = Math.abs(dh) / dx * 100; slopeIndex = index; }
        if (dh > 0) gain += dh; else loss -= dh;
    }
    profileState.valid = valid;
    profileState.total = total;
    profileState.slopeIndex = slopeIndex;
    const heights = valid.map(item => item.h);
    renderProfileChart(valid, total);
    const stats = document.createElement('dl');
    stats.className = 'monitor-facts';
    const max = Math.max(...heights);
    const min = Math.min(...heights);
    [['Chiều dài tuyến', `${total.toFixed(3)} km`], ['Cao nhất / thấp nhất', `${max.toFixed(1)} / ${min.toFixed(1)} m`], ['Chênh cao', `${(max - min).toFixed(1)} m`],
        ['Tổng lên / xuống', `${gain.toFixed(0)} / ${loss.toFixed(0)} m`], ['Độ dốc lớn nhất', `${maxSlope.toFixed(1)} % (giữa 2 mẫu liền kề)`], ['Bước lấy mẫu', `${(total / 99 * 1000).toFixed(0)} m`]]
        .forEach(([label, value]) => identifyRow(stats, label, value));
    document.getElementById('profile-chart')?.appendChild(stats);
    const note = document.createElement('p');
    note.className = 'monitor-method';
    note.textContent = 'Cao độ Copernicus DEM GLO-90 (độ phân giải ~90 m, DSM gồm cây/nhà, EGM2008) qua Open-Meteo. Bước mẫu nhỏ hơn 90 m không làm tăng độ chi tiết thật.';
    const exportButton = document.createElement('button');
    exportButton.type = 'button';
    exportButton.className = 'environment-small-btn';
    exportButton.textContent = 'Xuất CSV mặt cắt';
    exportButton.addEventListener('click', () => downloadText('mat-cat-dia-hinh.csv', toCsv([['Khoảng cách (km)', 'Vĩ độ', 'Kinh độ', 'Cao độ (m, EGM2008)'], ...valid.map(item => [item.km.toFixed(4), item.lat.toFixed(6), item.lng.toFixed(6), item.h.toFixed(1)])]), 'text/csv'));
    document.getElementById('profile-chart')?.append(note, exportButton);
    renderProfileStatus(`${valid.length}/100 điểm có cao độ.`);
    if (typeof onProfileFinished === 'function') onProfileFinished();
};

function renderProfileChart(valid, total) {
    const chart = document.getElementById('profile-chart');
    if (!chart) return;
    chart.replaceChildren();
    const width = 340;
    const height = 160;
    const pad = { left: 40, right: 8, top: 10, bottom: 22 };
    const svg = svgElement('svg', { viewBox: `0 0 ${width} ${height}`, class: 'tide-chart', role: 'img', 'aria-label': 'Mặt cắt địa hình' });
    const heights = valid.map(item => item.h);
    const min = Math.min(...heights);
    const max = Math.max(...heights);
    const span = Math.max(1, max - min);
    const x = km => pad.left + km / total * (width - pad.left - pad.right);
    const y = h => pad.top + (1 - (h - min) / span) * (height - pad.top - pad.bottom);
    const area = `M ${x(valid[0].km)} ${height - pad.bottom} ` + valid.map(item => `L ${x(item.km).toFixed(1)} ${y(item.h).toFixed(1)}`).join(' ') + ` L ${x(valid[valid.length - 1].km)} ${height - pad.bottom} Z`;
    svg.appendChild(svgElement('path', { d: area, class: 'profile-area' }));
    svg.appendChild(svgElement('path', { d: valid.map((item, index) => `${index ? 'L' : 'M'} ${x(item.km).toFixed(1)} ${y(item.h).toFixed(1)}`).join(' '), class: 'profile-line' }));
    [min, (min + max) / 2, max].forEach(value => {
        const label = svgElement('text', { x: pad.left - 4, y: y(value) + 3, class: 'tide-axis', 'text-anchor': 'end' });
        label.textContent = `${Math.round(value)} m`;
        svg.appendChild(label);
    });
    [0, total / 2, total].forEach(km => {
        const label = svgElement('text', { x: x(km), y: height - 6, class: 'tide-axis', 'text-anchor': 'middle' });
        label.textContent = `${km.toFixed(1)} km`;
        svg.appendChild(label);
    });
    chart.appendChild(svg);
}

/* ---------- 4d. Map click dispatcher for v3 tools ---------- */
function handleV3MapClick(event) {
    if (mapToolState.profile) { addProfilePoint(event.latlng); return; }
    if (mapToolState.climatePick) { window.climatePickAt(event.latlng); return; }
    if (mapToolState.coordPick) {
        mapToolState.coordPick = false;
        document.getElementById('map')?.classList.remove('is-picking');
        const input = document.getElementById('coord-input');
        const mode = document.getElementById('coord-mode');
        if (mode) mode.value = 'wgs2vn';
        if (input) input.value = `${event.latlng.lat.toFixed(7)}, ${event.latlng.lng.toFixed(7)}`;
        updateCoordFormVisibility();
        window.switchMainTab('coords');
        window.convertCoordinates();
        return;
    }
    if (isMapToolBusy()) return;
    const routing = document.getElementById('tab-routing')?.classList.contains('active');
    if (!routing) showIdentify(event.latlng);
}

/* ---------- 5. Exclusive thematic raster ---------- */
function enforceExclusiveRaster(config) {
    const exclusive = document.getElementById('exclusive-raster')?.checked !== false;
    if (!exclusive || !(config.type === 'wms' || config.type === 'xyz') || config.role === 'basemap') return 0;
    let hidden = 0;
    environmentalOverlays.forEach(other => {
        if (other === config || !other.visible || other.role === 'basemap' || !(other.type === 'wms' || other.type === 'xyz')) return;
        other.visible = false;
        map.removeLayer(other.layer);
        hidden += 1;
    });
    if (hidden) showToast(`Đã ẩn ${hidden} lớp raster khác để không chồng màu. Tắt “Chỉ hiện 1 lớp raster” để chồng nhiều lớp.`);
    return hidden;
}

/* ---------- 6. Tide gauges: PSMSL annual means (embedded) + IOC station links ---------- */
const IOC_VN_STATIONS = [
    { code: 'quin', name: 'Qui Nhơn', gloss: 75 },
    { code: 'vung', name: 'Vũng Tàu', gloss: null }
];

/* IOC's gml.php blocks cross-origin requests from browsers, so the two Vietnamese IOC stations
 * (read from ioc-sealevelmonitoring.org/list.php on 2026-10-13) are listed statically with links. */
window.loadIocTideStations = function() {
    removeEnvironmentalSourceLayers('ioc');
    const coords = { quin: [109.25, 13.767], vung: [107.072, 10.34] };
    const features = IOC_VN_STATIONS.map(station => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: coords[station.code] },
        properties: { 'Trạm': station.name, 'Mã IOC': station.code, 'Loại dữ liệu': 'Thời gian thực, mực nước tương đối (xem trang trạm)', stationCode: station.code }
    }));
    const config = {
        id: ++environmentalOverlayId, name: 'IOC · Trạm mực nước thời gian thực', category: 'tide', type: 'geojson', source: 'ioc',
        sourceUrl: 'https://www.ioc-sealevelmonitoring.org/', date: '', period: 'Thời gian thực (mở trang trạm)', opacity: 95, visible: true, errors: 0,
        featureCount: features.length, featureLabel: 'trạm', temporalEnabled: false, blendMode: 'normal', verticalDatum: 'Tương đối, hỏi đơn vị vận hành trạm', crs: 'EPSG:4326', layer: null
    };
    configureEnvironmentalPane(config);
    config.sourceData = { type: 'FeatureCollection', features };
    config.layer = makeEnvironmentalGeoJsonLayer(config.sourceData, 'tide', 'stationCode', config.paneName);
    config.bounds = config.layer.getBounds();
    registerEnvironmentalLayer(config);
    setEnvironmentalStatus('Đã hiện 2 trạm IOC tại Việt Nam. Bấm trạm để mở trang số liệu thời gian thực của IOC.');
};

/* ---------- 7. Overpass with fallback servers ---------- */
const OVERPASS_ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
async function overpassQuery(query) {
    const errors = [];
    for (const endpoint of OVERPASS_ENDPOINTS) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 30000);
        try {
            const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `data=${encodeURIComponent(query)}`, signal: controller.signal });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = await response.json();
            return { data, endpoint };
        } catch (error) {
            errors.push(`${new URL(endpoint).host}: ${error.name === 'AbortError' ? 'hết 30 s' : error.message}`);
        } finally {
            clearTimeout(timer);
        }
    }
    throw new Error(`Tất cả máy chủ Overpass đều lỗi (${errors.join('; ')}). Thử lại sau vài phút.`);
}

/* ---------- 8. Rail / panel navigation ---------- */
const PANEL_TITLES = {
    location: 'Bản đồ & tìm kiếm', layers: 'Lớp dữ liệu', zoning: 'Phân vùng môi trường', monitor: 'Giám sát & kết luận',
    coords: 'Chuyển tọa độ VN-2000', services: 'Dịch vụ', routing: 'Chỉ đường', tools: 'Công cụ'
};
window.railSelect = function(tab) {
    const active = document.getElementById(`tab-${tab}`)?.classList.contains('active');
    const collapsed = document.body.classList.contains('panel-collapsed');
    if (active && !collapsed) {
        document.body.classList.add('panel-collapsed');
    } else {
        document.body.classList.remove('panel-collapsed');
        window.switchMainTab(tab);
    }
    setTimeout(() => map.invalidateSize(), 220);
};
window.togglePanel = function() {
    document.body.classList.toggle('panel-collapsed');
    setTimeout(() => map.invalidateSize(), 220);
};
const legacySwitchMainTab = window.switchMainTab;
window.switchMainTab = function(tab) {
    document.body.classList.remove('panel-collapsed');
    legacySwitchMainTab(tab);
    const title = document.getElementById('panel-title');
    if (title) title.textContent = PANEL_TITLES[tab] || '';
    if (tab === 'zoning') updateZonalSourceOptions();
};
window.quickTool = function(tool) {
    if (tool === 'measure') window.openMeasureTool('line');
    if (tool === 'profile') window.openProfileTool();
};

/* ---------- Init ---------- */
window.addEventListener('DOMContentLoaded', () => {
    const searchSlot = document.getElementById('topbar-search-slot');
    const searchWrap = document.getElementById('search-place')?.parentElement;
    if (searchSlot && searchWrap) {
        const oldSection = searchWrap.closest('.section');
        searchSlot.appendChild(searchWrap);
        // The panel section kept only its heading after the move
        if (oldSection && !oldSection.querySelector('input, button, select')) oldSection.hidden = true;
        searchWrap.classList.add('topbar-search-box');
        document.getElementById('search-place').placeholder = 'Tìm địa điểm, địa chỉ…';
    }
    // Focusing inputs inside popups near the edge scrolls the overflow:hidden map box and misaligns tiles
    const mapBox = typeof map !== 'undefined' && map.getContainer ? map.getContainer() : null;
    if (mapBox) mapBox.addEventListener('scroll', () => { if (mapBox.scrollTop || mapBox.scrollLeft) { mapBox.scrollTop = 0; mapBox.scrollLeft = 0; } });
    const authSlot = document.getElementById('topbar-auth-slot');
    const authNav = document.getElementById('auth-nav');
    if (authSlot && authNav) authSlot.appendChild(authNav);

    const meridian = document.getElementById('coord-meridian');
    if (meridian) {
        const groups = new Map();
        VN2000_MERIDIANS.forEach(([name, deg, min]) => {
            const value = String(deg + min / 60);
            if (!groups.has(value)) groups.set(value, []);
            groups.get(value).push(name);
        });
        [...groups.entries()].sort((a, b) => Number(a[0]) - Number(b[0])).forEach(([value, names]) => {
            const option = document.createElement('option');
            option.value = value;
            option.textContent = `${formatMeridian(Number(value))} · ${names.join(', ')}`;
            meridian.appendChild(option);
        });
        const custom = document.createElement('option');
        custom.value = 'custom';
        custom.textContent = 'Nhập kinh tuyến khác…';
        meridian.appendChild(custom);
        meridian.value = '108.25';
    }
    ['coord-zone-width', 'coord-meridian', 'coord-mode'].forEach(id => document.getElementById(id)?.addEventListener('change', updateCoordFormVisibility));
    updateCoordFormVisibility();

    const month = document.getElementById('zoning-month');
    if (month && !month.options.length) {
        for (let m = 1; m <= 12; m += 1) {
            const option = document.createElement('option');
            option.value = String(m);
            option.textContent = `Tháng ${m}`;
            month.appendChild(option);
        }
        month.value = '4';
    }
    updateZonalSourceOptions();
    map.on('click', handleV3MapClick);
    const title = document.getElementById('panel-title');
    if (title) title.textContent = PANEL_TITLES.location;
});


/* =====================================================================
   WEBGIS v4 · grouped panels, map corners, tool windows, keyword-driven
   literature search (OpenAlex / Crossref), USGS live earthquakes.
   ===================================================================== */

/* ---------- 0. Small helpers ---------- */
function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
}
function safeHttpUrl(value) {
    try {
        const url = new URL(String(value));
        return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
    } catch (error) {
        return null;
    }
}
function storageGet(key, fallback) {
    try {
        const raw = window.localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
    } catch (error) {
        return fallback;
    }
}
function storageSet(key, value) {
    try { window.localStorage.setItem(key, JSON.stringify(value)); } catch (error) { /* private mode: keep in memory only */ }
}
function fmtLength(meters) {
    return meters >= 1000 ? `${(meters / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 3 })} km` : `${meters.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} m`;
}
function fmtArea(m2) {
    if (m2 >= 1e6) return `${(m2 / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 3 })} km² (${(m2 / 1e4).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} ha)`;
    if (m2 >= 1e4) return `${(m2 / 1e4).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} ha`;
    return `${m2.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} m²`;
}
async function fetchJsonWithTimeout(url, ms = 15000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return await response.json();
    } catch (error) {
        if (error.name === 'AbortError') throw new Error(`quá ${Math.round(ms / 1000)} s`);
        throw error;
    } finally {
        clearTimeout(timer);
    }
}

/* ---------- 1. Navigation: 6 rail items, tools family returns to "Công cụ" ---------- */
const TAB_META = {
    location: ['Bắt đầu', 'Tìm địa điểm, chọn vùng, chọn việc cần làm'],
    layers: ['Lớp dữ liệu', 'Tích để hiện lớp · đổi năm ở thanh thời gian'],
    zoning: ['Phân vùng môi trường', '3 bước: khu vực → năm → chạy'],
    monitor: ['Giám sát theo mục đích', '2 bước: chọn mục đích → phân tích'],
    research: ['Tài liệu tham khảo', 'Bài báo theo từ khóa máy nhận ra'],
    tools: ['Công cụ', 'Đo đạc, mặt cắt, tọa độ, nhập/xuất'],
    coords: ['Chuyển tọa độ VN-2000', 'WGS 84 ⇄ VN-2000 theo TT 973/2001'],
    services: ['Dịch vụ quanh đây', 'Thời tiết, trạm xăng, bệnh viện…'],
    routing: ['Chỉ đường', 'Bấm điểm đi và điểm đến trên bản đồ']
};
const RAIL_PARENT = { coords: 'tools', services: 'tools', routing: 'tools' };
let currentTabV4 = 'location';

window.switchMainTab = function(tab) {
    const content = document.getElementById(`tab-${tab}`);
    if (!content) return;
    document.body.classList.remove('panel-collapsed');
    const railTab = RAIL_PARENT[tab] || tab;
    document.querySelectorAll('.app-rail .main-tab').forEach(button => button.classList.toggle('active', button.dataset.tab === railTab));
    document.querySelectorAll('.sidebar .tab-content').forEach(node => node.classList.toggle('active', node === content));
    const [title, subtitle] = TAB_META[tab] || ['', ''];
    const titleNode = document.getElementById('panel-title');
    const subtitleNode = document.getElementById('panel-subtitle');
    if (titleNode) titleNode.textContent = title;
    if (subtitleNode) subtitleNode.textContent = subtitle;
    const back = document.getElementById('panel-back');
    if (back) back.hidden = !RAIL_PARENT[tab];
    content.scrollTop = 0;
    if (tab === 'routing' && typeof singleClickMarker !== 'undefined' && singleClickMarker) {
        map.removeLayer(singleClickMarker);
        singleClickMarker = null;
    }
    if (tab === 'zoning' && typeof updateZonalSourceOptions === 'function') updateZonalSourceOptions();
    if (tab === 'coords') bumpKeywords(['vn2000', 'projection'], 'tab Tọa độ', 2);
    if (tab === 'zoning') bumpKeywords(['zoning'], 'tab Phân vùng', 1);
    currentTabV4 = tab;
    if (tab === 'research') refreshKeywordChips();
    setTimeout(() => map.invalidateSize(), 230);
};

function openGroup(tab, key) {
    window.switchMainTab(tab);
    const group = document.querySelector(`#tab-${tab} .ui-group[data-group="${key}"]`);
    if (!group) return;
    group.open = true;
    setTimeout(() => group.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60);
}
window.openLayerGroup = key => openGroup('layers', key);
window.openToolGroup = key => openGroup('tools', key);

/* ---------- 2. Segmented controls bound to hidden selects ---------- */
function bindSegmented(container, onChange) {
    if (!container) return;
    container.addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button || !container.contains(button)) return;
        container.querySelectorAll('button').forEach(item => {
            const on = item === button;
            item.classList.toggle('is-on', on);
            if (item.getAttribute('role') === 'radio') item.setAttribute('aria-checked', String(on));
        });
        onChange(button);
    });
}
function setSegmentValue(container, attr, value) {
    container?.querySelectorAll('button').forEach(item => {
        const on = item.dataset[attr] === value;
        item.classList.toggle('is-on', on);
        if (item.getAttribute('role') === 'radio') item.setAttribute('aria-checked', String(on));
    });
}

function updateZoningExtentHint() {
    const hint = document.getElementById('zoning-extent-hint');
    const mode = document.getElementById('zoning-extent')?.value || 'view';
    if (!hint) return;
    if (mode === 'view') {
        const zoom = map.getZoom();
        hint.textContent = `Zoom hiện tại ${zoom}. ${zoom < 9 ? 'Khung nhìn rất rộng: ô lưới sẽ lớn (vài km). Nên phóng tới cấp huyện (zoom 10–11).' : 'Phù hợp để ô lưới ≈ 1 km.'}`;
    } else if (mode === 'aoi') {
        hint.textContent = typeof activeStudyArea !== 'undefined' && activeStudyArea
            ? 'Dùng AOI đang chọn ở tab Lớp dữ liệu.'
            : 'Chưa có AOI. Vẽ polygon (thanh công cụ bên phải bản đồ) rồi chọn “Dùng polygon gần nhất” ở Lớp dữ liệu → Vùng nghiên cứu.';
    } else {
        hint.textContent = 'Cả vùng quan sát rất rộng: ô lưới sẽ lớn, chỉ hợp để xem tổng quát.';
    }
}

/* ---------- 3. Purpose tiles (Giám sát) ---------- */
const PURPOSE_ICONS = { mangrove: 'leaf', flood: 'tide', marine: 'tide', 'coastal-design': 'datum', urban: 'grid', air: 'quake' };
const PURPOSE_SVG = {
    leaf: '<path d="M5 19C5 9 11 4 20 4c0 9-5 15-15 15Zm0 0 7-7"/>',
    tide: '<path d="M2 15c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2M2 20c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2M12 3v7"/>',
    datum: '<path d="M4 20h16M7 20V8l5-4 5 4v12M10 14h4"/>',
    grid: '<path d="M4 20V9l5-3v14M9 20V4l6 3v13M15 20v-9l5 2v7"/>',
    quake: '<path d="M8 17a4 4 0 1 1 .5-8A5 5 0 0 1 18 10a3.5 3.5 0 0 1 0 7Z"/>',
    marine: '<path d="M3 12c3-4 6-4 9 0s6 4 9 0M3 18c3-4 6-4 9 0s6 4 9 0M12 3v5"/>'
};
function renderPurposeTiles() {
    const box = document.getElementById('purpose-tiles');
    const select = document.getElementById('monitor-purpose');
    if (!box || !select || typeof MONITOR_PURPOSES === 'undefined') return;
    box.replaceChildren();
    MONITOR_PURPOSES.forEach(purpose => {
        const tile = el('button', 'purpose-tile');
        tile.type = 'button';
        tile.dataset.key = purpose.key;
        tile.setAttribute('role', 'radio');
        const iconKey = purpose.key === 'marine' ? 'marine' : PURPOSE_ICONS[purpose.key] || 'leaf';
        const icon = el('span', 'purpose-tile-icon');
        icon.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${PURPOSE_SVG[iconKey]}</svg>`;
        const name = el('strong', '', purpose.name);
        const meta = el('span', '', `${purpose.layers.length} lớp${purpose.tide ? ' + trạm triều' : ''}${purpose.point ? ' + điểm' : ''}`);
        tile.append(icon, name, meta);
        tile.addEventListener('click', () => {
            select.value = purpose.key;
            select.dispatchEvent(new Event('change'));
            syncPurposeTiles();
        });
        box.appendChild(tile);
    });
    syncPurposeTiles();
}
function syncPurposeTiles() {
    const value = document.getElementById('monitor-purpose')?.value;
    document.querySelectorAll('#purpose-tiles .purpose-tile').forEach(tile => {
        const on = tile.dataset.key === value;
        tile.classList.toggle('is-on', on);
        tile.setAttribute('aria-checked', String(on));
    });
}
window.runMonitorPurpose = async function() {
    const button = document.getElementById('monitor-run');
    if (button) button.disabled = true;
    try {
        await window.loadPurposeStack();
        const key = document.getElementById('monitor-purpose')?.value;
        bumpKeywords(KW_BY_PURPOSE[key] || [], 'mục đích giám sát', 4);
        document.getElementById('monitor-result-title')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    } finally {
        if (button) button.disabled = false;
    }
};

/* ---------- 4. Layer list: one compact row per layer, settings folded ---------- */
const openLayerSettings = new Set();
const _renderEnvironmentalOverlaysV3 = renderEnvironmentalOverlays;
renderEnvironmentalOverlays = function() {
    _renderEnvironmentalOverlaysV3();
    const list = document.getElementById('environment-layer-list');
    if (!list) return;
    // Basemaps are switched in the bottom-right corner of the map, not listed here
    list.querySelectorAll('.environment-layer-group').forEach(group => {
        const first = group.querySelector('.environment-layer-item');
        const config = first && environmentalOverlays.find(item => String(item.id) === first.dataset.layerId);
        if (config && config.role === 'basemap') group.remove();
    });
    list.querySelectorAll('.environment-layer-item').forEach(item => {
        const config = environmentalOverlays.find(layer => String(layer.id) === item.dataset.layerId);
        if (!config || item.dataset.compact) return;
        item.dataset.compact = '1';
        const heading = item.querySelector('.environment-layer-heading');
        const actions = heading?.querySelector('.environment-layer-actions');
        const checkbox = heading?.querySelector('input[type="checkbox"]');
        if (checkbox) checkbox.classList.add('layer-switch');
        const settings = el('details', 'layer-settings');
        settings.open = openLayerSettings.has(config.id);
        settings.addEventListener('toggle', () => {
            if (settings.open) openLayerSettings.add(config.id); else openLayerSettings.delete(config.id);
        });
        const summary = el('summary', 'layer-settings-summary', 'Thiết lập');
        settings.appendChild(summary);
        const body = el('div', 'layer-settings-body');
        const keep = new Set([heading, item.querySelector('.environment-layer-meta'), item.querySelector('.layer-coverage-badge'), item.querySelector('.environment-layer-error')]);
        [...item.children].forEach(child => { if (!keep.has(child)) body.appendChild(child); });
        if (actions) {
            const remove = actions.querySelector('.environment-remove-btn');
            const order = el('div', 'layer-order-row');
            order.appendChild(el('span', '', 'Thứ tự & tác vụ'));
            [...actions.children].forEach(child => { if (child !== remove) order.appendChild(child); });
            body.prepend(order);
            if (remove) {
                remove.textContent = '×';
                remove.title = 'Gỡ lớp khỏi bản đồ';
            }
        }
        const kwIds = layerKeywordIds(config);
        if (kwIds.length) {
            const literature = el('button', 'ui-btn-text layer-literature', 'Tìm bài báo về lớp này →');
            literature.type = 'button';
            literature.addEventListener('click', () => window.openLiterature(kwIds, `lớp ${config.name}`));
            body.appendChild(literature);
        }
        settings.appendChild(body);
        item.appendChild(settings);
    });
    const empty = list.querySelector('.environment-empty');
    const overlays = environmentalOverlays.filter(config => config.role !== 'basemap');
    if (!overlays.length && !empty) {
        list.replaceChildren(el('p', 'environment-empty', 'Chưa có lớp nào. Tích một lớp ở “Danh mục dữ liệu” bên dưới.'));
    } else if (empty) {
        empty.textContent = 'Chưa có lớp nào. Tích một lớp ở “Danh mục dữ liệu” bên dưới.';
    }
    const count = document.getElementById('active-layer-count');
    if (count) count.textContent = `${overlays.filter(config => config.visible).length}/${overlays.length}`;
    syncCatalogChecks();
    updateTimelineVisibility();
};

/* ---------- 5. Catalog as a layer tree with check boxes ---------- */
const POINT_SOURCES = [
    { source: 'psmsl', name: 'PSMSL · 7 trạm triều Việt Nam', meta: 'Mực nước trung bình năm 1957–2024 · nhúng sẵn', load: () => window.loadTideStations(), category: 'tide' },
    { source: 'ioc', name: 'IOC · trạm mực nước thời gian thực', meta: 'Qui Nhơn, Vũng Tàu · mở trang trạm', load: () => window.loadIocTideStations(), category: 'tide' },
    { source: 'gbif', name: 'GBIF · ghi nhận đa dạng sinh học', meta: 'Điểm ghi nhận loài trong vùng quan sát', load: () => window.loadGbifObservations(), category: 'ecosystem' },
    { source: 'usgs', name: 'USGS · động đất 30 ngày (M ≥ 2,5)', meta: 'Trực tiếp, tự làm mới 10 phút', load: () => window.loadUsgsEarthquakes(), category: 'hazard' }
];
function catalogCheckbox(labelText, checked, onChange) {
    const label = el('label', 'catalog-check');
    const input = el('input');
    input.type = 'checkbox';
    input.checked = checked;
    input.setAttribute('aria-label', labelText);
    input.addEventListener('change', () => onChange(input));
    label.appendChild(input);
    return label;
}
function setLayerVisible(config, visible) {
    if (visible && typeof enforceExclusiveRaster === 'function') enforceExclusiveRaster(config);
    window.LayerManager.toggle(config.id, visible);
}
const _renderEnvironmentalCatalogV3 = renderEnvironmentalCatalog;
renderEnvironmentalCatalog = function() {
    _renderEnvironmentalCatalogV3();
    document.querySelectorAll('#env-catalog .env-catalog-item').forEach(row => {
        const key = row.dataset.key;
        const entry = environmentalCatalogByKey[key];
        const add = row.querySelector('.env-catalog-add');
        if (add) add.classList.add('legacy-hidden');
        const text = row.querySelector('.env-catalog-text');
        const coverage = row.querySelector('.env-catalog-coverage');
        const info = row.querySelector('.env-catalog-info');
        if (info && coverage) {
            info.querySelector('summary').textContent = 'ⓘ';
            info.querySelector('summary').title = 'Độ phủ thời gian, đọc được gì, giới hạn';
            info.insertBefore(coverage, info.children[1] || null);
        }
        const check = catalogCheckbox(`Hiện lớp ${entry?.name || key}`, false, async input => {
            const loaded = environmentalOverlays.find(config => config.catalogKey === key);
            input.disabled = true;
            try {
                if (loaded) setLayerVisible(loaded, input.checked);
                else if (input.checked) {
                    await window.addCatalogLayer(key);
                    bumpKeywords(KW_BY_CATALOG[key] || [], `lớp ${entry?.name || key}`, 2);
                }
            } finally {
                input.disabled = false;
                syncCatalogChecks();
            }
        });
        row.insertBefore(check, text);
    });
    renderPointCatalog();
    syncCatalogChecks();
};
function renderPointCatalog() {
    const box = document.getElementById('point-catalog');
    if (!box) return;
    box.replaceChildren();
    const group = el('details', 'env-catalog-group');
    group.open = true;
    group.style.setProperty('--cat-color', environmentalColors.tide);
    const summary = el('summary');
    summary.append(el('i', 'cat-swatch'), el('span', '', 'Lớp điểm: trạm, ghi nhận, động đất'), el('span', 'env-catalog-count', String(POINT_SOURCES.length)));
    group.appendChild(summary);
    POINT_SOURCES.forEach(item => {
        const row = el('div', 'env-catalog-item');
        row.dataset.source = item.source;
        row.style.setProperty('--cat-color', environmentalColors[item.category] || environmentalColors.other);
        const text = el('div', 'env-catalog-text');
        text.append(el('strong', '', item.name), el('span', 'env-catalog-meta', item.meta));
        const check = catalogCheckbox(`Hiện ${item.name}`, false, async input => {
            const loaded = environmentalOverlays.filter(config => config.source === item.source);
            input.disabled = true;
            try {
                if (loaded.length) loaded.forEach(config => window.LayerManager.toggle(config.id, input.checked));
                else if (input.checked) {
                    await item.load();
                    bumpKeywords(KW_BY_SOURCE[item.source] || [], item.name, 2);
                }
            } finally {
                input.disabled = false;
                syncCatalogChecks();
            }
        });
        row.append(check, text);
        group.appendChild(row);
    });
    box.appendChild(group);
}
function syncCatalogChecks() {
    document.querySelectorAll('#env-catalog .env-catalog-item').forEach(row => {
        const config = environmentalOverlays.find(item => item.catalogKey === row.dataset.key);
        const input = row.querySelector('.catalog-check input');
        if (input && !input.disabled) input.checked = Boolean(config && config.visible);
        row.classList.toggle('is-loaded', Boolean(config));
    });
    document.querySelectorAll('#point-catalog .env-catalog-item').forEach(row => {
        const configs = environmentalOverlays.filter(item => item.source === row.dataset.source);
        const input = row.querySelector('.catalog-check input');
        if (input && !input.disabled) input.checked = configs.some(config => config.visible);
        row.classList.toggle('is-loaded', configs.length > 0);
    });
}

/* ---------- 6. Bottom-centre timeline ---------- */
function updateTimelineVisibility() {
    const timeline = document.getElementById('map-timeline');
    if (!timeline) return;
    const temporal = environmentalOverlays.some(config => config.role !== 'basemap' && config.temporalEnabled);
    timeline.hidden = !temporal;
    paintTimelineTrack();
}
function paintTimelineTrack() {
    const slider = document.getElementById('workspace-time-slider');
    if (!slider) return;
    const min = Number(slider.min);
    const max = Number(slider.max);
    const pct = year => Math.max(0, Math.min(100, (year - min) / Math.max(1, max - min) * 100));
    const a = pct(2009.5);
    const b = pct(2019.5);
    slider.style.setProperty('--tl-fill', `linear-gradient(90deg, var(--phase-1) 0 ${a}%, var(--phase-2) ${a}% ${b}%, var(--phase-3) ${b}% 100%)`);
}
function syncNewLayerYear(year) {
    // New catalog layers open at the timeline year, so the panel needs no second year control
    const yearInput = document.getElementById('environment-year');
    if (!yearInput) return;
    yearInput.min = '1984';
    yearInput.max = String(new Date().getFullYear());
    yearInput.value = String(year);
    if (typeof window.syncEnvironmentalYear === 'function') window.syncEnvironmentalYear();
}
const _togglePlaybackV3 = window.toggleEnvironmentalTimePlayback;
window.toggleEnvironmentalTimePlayback = function() {
    _togglePlaybackV3();
    const play = document.getElementById('tl-play');
    if (play) {
        const running = typeof environmentalTimePlayback !== 'undefined' && Boolean(environmentalTimePlayback);
        play.textContent = running ? '❚❚' : '▶';
        play.setAttribute('aria-label', running ? 'Dừng phát' : 'Phát chuỗi năm');
        play.classList.toggle('is-on', running);
    }
};

/* ---------- 7. Basemap switch (bottom-right corner) ---------- */
function updateBasemapSelection(layerName) {
    document.querySelectorAll('.basemap-option, .bm-option').forEach(option => option.classList.toggle('active', option.dataset.layer === layerName));
    const thumb = document.getElementById('bm-current-thumb');
    if (thumb) thumb.className = `bm-thumb ${layerName}-preview`;
}
window.toggleBasemapSwitch = function(force) {
    const options = document.getElementById('bm-options');
    const button = document.getElementById('bm-current');
    if (!options || !button) return;
    const open = force === undefined ? options.hidden : force;
    options.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
};
window.pickBasemap = function(key) {
    window.toggleLayer(key);
    window.toggleBasemapSwitch(false);
};

/* ---------- 8. Tool windows (top-left corner) ---------- */
function openToolWindow(name) {
    document.querySelectorAll('#dock-top-left .tool-window').forEach(win => {
        if (win.id !== `tool-${name}`) closeToolWindow(win.id.replace('tool-', ''), true);
    });
    const win = document.getElementById(`tool-${name}`);
    if (win) win.hidden = false;
    document.querySelectorAll('.mt-btn[data-tool]').forEach(button => button.classList.toggle('is-on', button.dataset.tool === name));
}
window.closeToolWindow = function(name, silent) {
    const win = document.getElementById(`tool-${name}`);
    if (win) win.hidden = true;
    document.querySelector(`.mt-btn[data-tool="${name}"]`)?.classList.remove('is-on');
    if (name === 'measure' && measureState.active) stopMeasurePicking();
    if (name === 'profile' && mapToolState.profile) {
        mapToolState.profile = false;
        document.getElementById('map')?.classList.remove('is-picking');
    }
    if (!silent) map.getContainer().focus?.();
};

/* ---------- 9. Measure tool: point / line / polygon ---------- */
const measureState = { mode: 'line', active: false, points: [], layer: null, done: false };
const WGS84_A = 6378137;
const WGS84_F = 1 / 298.257223563;
function vincentyM(p1, p2) {
    // Inverse geodesic on the WGS 84 ellipsoid (Vincenty 1975); falls back to Leaflet's sphere if it does not converge
    const rad = Math.PI / 180;
    const b = WGS84_A * (1 - WGS84_F);
    const L = (p2.lng - p1.lng) * rad;
    const U1 = Math.atan((1 - WGS84_F) * Math.tan(p1.lat * rad));
    const U2 = Math.atan((1 - WGS84_F) * Math.tan(p2.lat * rad));
    const sinU1 = Math.sin(U1), cosU1 = Math.cos(U1), sinU2 = Math.sin(U2), cosU2 = Math.cos(U2);
    let lambda = L;
    let iter = 0;
    let sinSigma, cosSigma, sigma, cos2Alpha, cos2SigmaM;
    do {
        const sinLambda = Math.sin(lambda), cosLambda = Math.cos(lambda);
        sinSigma = Math.sqrt((cosU2 * sinLambda) ** 2 + (cosU1 * sinU2 - sinU1 * cosU2 * cosLambda) ** 2);
        if (sinSigma === 0) return 0;
        cosSigma = sinU1 * sinU2 + cosU1 * cosU2 * cosLambda;
        sigma = Math.atan2(sinSigma, cosSigma);
        const sinAlpha = cosU1 * cosU2 * sinLambda / sinSigma;
        cos2Alpha = 1 - sinAlpha * sinAlpha;
        cos2SigmaM = cos2Alpha ? cosSigma - 2 * sinU1 * sinU2 / cos2Alpha : 0;
        const C = WGS84_F / 16 * cos2Alpha * (4 + WGS84_F * (4 - 3 * cos2Alpha));
        const previous = lambda;
        lambda = L + (1 - C) * WGS84_F * sinAlpha * (sigma + C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM)));
        if (Math.abs(lambda - previous) < 1e-12) break;
    } while (++iter < 200);
    if (iter >= 200) return map.distance(p1, p2);
    const uSq = cos2Alpha * (WGS84_A * WGS84_A - b * b) / (b * b);
    const A = 1 + uSq / 16384 * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)));
    const B = uSq / 1024 * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)));
    const deltaSigma = B * sinSigma * (cos2SigmaM + B / 4 * (cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM) - B / 6 * cos2SigmaM * (-3 + 4 * sinSigma * sinSigma) * (-3 + 4 * cos2SigmaM * cos2SigmaM)));
    return b * A * (sigma - deltaSigma);
}
function geodesicAreaM2(latlngs) {
    // Shoelace in a Lambert azimuthal equal-area projection on WGS 84, centred on the polygon
    if (latlngs.length < 3) return 0;
    const lat0 = latlngs.reduce((sum, p) => sum + p.lat, 0) / latlngs.length;
    const lon0 = latlngs.reduce((sum, p) => sum + p.lng, 0) / latlngs.length;
    let xy;
    if (typeof proj4 !== 'undefined') {
        const laea = `+proj=laea +lat_0=${lat0} +lon_0=${lon0} +x_0=0 +y_0=0 +ellps=WGS84 +units=m +no_defs`;
        xy = latlngs.map(p => proj4('EPSG:4326', laea, [p.lng, p.lat]));
    } else {
        const R = 6371007.2;
        const rad = Math.PI / 180;
        xy = latlngs.map(p => [R * (p.lng - lon0) * rad * Math.cos(lat0 * rad), R * (p.lat - lat0) * rad]);
    }
    let area = 0;
    for (let i = 0; i < xy.length; i += 1) {
        const [x1, y1] = xy[i];
        const [x2, y2] = xy[(i + 1) % xy.length];
        area += x1 * y2 - x2 * y1;
    }
    return Math.abs(area) / 2;
}
function pathLengthM(latlngs, closed) {
    let total = 0;
    for (let i = 1; i < latlngs.length; i += 1) total += vincentyM(latlngs[i - 1], latlngs[i]);
    if (closed && latlngs.length > 2) total += vincentyM(latlngs[latlngs.length - 1], latlngs[0]);
    return total;
}
function vn2000Text(latlng) {
    try {
        const setup = currentVn2000Setup();
        const tm = wgsToVn2000(latlng.lat, latlng.lng, setup);
        return `X ${tm.x.toFixed(2)} · Y ${tm.y.toFixed(2)}`;
    } catch (error) {
        return '—';
    }
}
window.openMeasureTool = function(mode) {
    openToolWindow('measure');
    if (mode && mode !== measureState.mode) setMeasureMode(mode);
    startMeasurePicking();
    bumpKeywords(['mapping'], 'công cụ đo', 1);
};
function startMeasurePicking() {
    if (measureState.done) { measureState.points = []; measureState.done = false; }
    measureState.active = true;
    isMeasuring = true;  // legacy click handlers already skip while this flag is set
    map.doubleClickZoom.disable();
    document.getElementById('map')?.classList.add('is-picking');
    renderMeasure();
}
function stopMeasurePicking() {
    measureState.active = false;
    isMeasuring = false;
    map.doubleClickZoom.enable();
    document.getElementById('map')?.classList.remove('is-picking');
    renderMeasure();
}
function setMeasureMode(mode) {
    measureState.mode = mode;
    measureState.points = [];
    measureState.done = false;
    setSegmentValue(document.getElementById('measure-mode'), 'mode', mode);
    if (!measureState.active) startMeasurePicking();
    renderMeasure();
}
window.finishMeasure = function() {
    const need = measureState.mode === 'polygon' ? 3 : measureState.mode === 'line' ? 2 : 1;
    if (measureState.points.length < need) {
        showToast(`Cần ít nhất ${need} điểm cho kiểu đo này.`, 'warn');
        return;
    }
    measureState.done = true;
    stopMeasurePicking();
    const stats = measureSummary();
    showToast(stats.toast);
};
window.undoMeasure = function() {
    measureState.points.pop();
    if (measureState.done) { measureState.done = false; startMeasurePicking(); }
    renderMeasure();
};
window.clearMeasure = function() {
    measureState.points = [];
    measureState.done = false;
    if (measureState.layer) measureState.layer.clearLayers();
    if (document.getElementById('tool-measure') && !document.getElementById('tool-measure').hidden) startMeasurePicking();
    else renderMeasure();
};
function measureSummary() {
    const pts = measureState.points;
    if (measureState.mode === 'point') {
        const last = pts[pts.length - 1];
        return {
            rows: [['Số điểm', String(pts.length)], ...(last ? [['Điểm cuối · WGS 84', `${last.lat.toFixed(6)}, ${last.lng.toFixed(6)}`], ['Điểm cuối · VN-2000', vn2000Text(last)]] : [])],
            toast: `Đã ghi ${pts.length} điểm.`
        };
    }
    if (measureState.mode === 'line') {
        const length = pathLengthM(pts, false);
        const lastSegment = pts.length > 1 ? vincentyM(pts[pts.length - 2], pts[pts.length - 1]) : 0;
        return { rows: [['Số điểm', String(pts.length)], ['Chiều dài', fmtLength(length)], ['Đoạn cuối', fmtLength(lastSegment)]], toast: `Chiều dài tuyến: ${fmtLength(length)}.` };
    }
    const area = geodesicAreaM2(pts);
    const perimeter = pathLengthM(pts, true);
    return { rows: [['Số đỉnh', String(pts.length)], ['Diện tích', fmtArea(area)], ['Chu vi', fmtLength(perimeter)]], toast: `Diện tích: ${fmtArea(area)}, chu vi ${fmtLength(perimeter)}.` };
}
function renderMeasure() {
    if (!measureState.layer) measureState.layer = L.layerGroup().addTo(map);
    const layer = measureState.layer;
    layer.clearLayers();
    const pts = measureState.points;
    const color = '#0b3b4a';
    if (measureState.mode === 'line' && pts.length > 1) L.polyline(pts, { color, weight: 3, dashArray: measureState.done ? null : '6 5' }).addTo(layer);
    if (measureState.mode === 'polygon' && pts.length > 1) L.polygon(pts, { color, weight: 2.5, fillColor: '#e0a23b', fillOpacity: 0.22, dashArray: measureState.done ? null : '6 5' }).addTo(layer);
    pts.forEach((point, index) => {
        const marker = L.circleMarker(point, { radius: measureState.mode === 'point' ? 6 : 4.5, color: '#fff', weight: 2, fillColor: measureState.mode === 'point' ? '#d64545' : color, fillOpacity: 1 }).addTo(layer);
        if (measureState.mode === 'point') marker.bindTooltip(String(index + 1), { permanent: true, direction: 'top', className: 'measure-label', offset: [0, -6] });
    });
    const hint = document.getElementById('measure-hint');
    if (hint) {
        hint.textContent = measureState.active
            ? measureState.mode === 'point' ? 'Bấm lên bản đồ để ghi điểm. Mỗi điểm hiện tọa độ WGS 84 và VN-2000.'
                : 'Bấm lên bản đồ để thêm đỉnh. Bấm đúp hoặc “Hoàn tất” để kết thúc.'
            : measureState.done ? 'Đã hoàn tất. Bấm “Lùi 1 điểm” để sửa hoặc “Xóa” để đo lại.' : 'Chọn kiểu đo rồi bấm lên bản đồ.';
    }
    const stats = document.getElementById('measure-stats');
    if (stats) {
        stats.replaceChildren();
        measureSummary().rows.forEach(([label, value]) => {
            stats.append(el('dt', '', label), el('dd', '', value));
        });
    }
    const list = document.getElementById('measure-vertices');
    if (list) {
        list.replaceChildren();
        pts.slice(-30).forEach((point, offset) => {
            const index = Math.max(0, pts.length - 30) + offset;
            const item = el('li');
            item.append(el('b', '', String(index + 1)), el('span', '', `${point.lat.toFixed(6)}, ${point.lng.toFixed(6)}`));
            if (measureState.mode === 'point') item.append(el('small', '', vn2000Text(point)));
            list.appendChild(item);
        });
    }
    const links = document.getElementById('measure-links');
    if (links) links.hidden = !(measureState.done && pts.length);
}
window.exportMeasure = function(kind) {
    const pts = measureState.points;
    if (!pts.length) return;
    if (kind === 'csv') {
        const rows = [['STT', 'Vĩ độ', 'Kinh độ', 'VN-2000']];
        pts.forEach((point, index) => rows.push([index + 1, point.lat.toFixed(7), point.lng.toFixed(7), vn2000Text(point)]));
        measureSummary().rows.forEach(([label, value]) => rows.push([label, value, '', '']));
        downloadText(`do-dac-${measureState.mode}.csv`, toCsv(rows), 'text/csv');
        return;
    }
    const coords = pts.map(point => [Number(point.lng.toFixed(7)), Number(point.lat.toFixed(7))]);
    const geometry = measureState.mode === 'point' ? { type: 'MultiPoint', coordinates: coords }
        : measureState.mode === 'line' ? { type: 'LineString', coordinates: coords }
            : { type: 'Polygon', coordinates: [[...coords, coords[0]]] };
    const properties = Object.fromEntries(measureSummary().rows);
    downloadText(`do-dac-${measureState.mode}.geojson`, JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry, properties }] }), 'application/geo+json');
};
function handleMeasureClick(event) {
    if (!measureState.active) return;
    measureState.points.push(event.latlng);
    renderMeasure();
}
function handleMeasureDblClick(event) {
    if (!measureState.active) return;
    if (event.originalEvent) L.DomEvent.preventDefault(event.originalEvent);
    // A double-click adds the same vertex twice; drop the duplicate
    const pts = measureState.points;
    if (pts.length > 1 && pts[pts.length - 1].equals(pts[pts.length - 2])) pts.pop();
    window.finishMeasure();
}

/* Busy state: v3 identify and legacy click handlers check this */
function isMapToolBusy() {
    return Boolean(isMeasuring || currentDrawMode || isAddingMode || measureState.active ||
        (typeof pointAnalysisArmed !== 'undefined' && pointAnalysisArmed) ||
        mapToolState.profile || mapToolState.coordPick || mapToolState.climatePick);
}

/* ---------- 10. Profile tool window + highest / lowest / steepest marks ---------- */
let profileMarkLayer = null;
window.openProfileTool = function() {
    openToolWindow('profile');
    window.startTerrainProfile();
    bumpKeywords(['profile', 'dem'], 'mặt cắt địa hình', 3);
};
function onProfileFinished() {
    const marks = document.getElementById('profile-marks');
    if (marks) marks.hidden = !(profileState.valid && profileState.valid.length > 1);
}
function placeProfileMark(kind) {
    const valid = profileState.valid;
    if (!valid || valid.length < 2) return;
    let point;
    let label;
    if (kind === 'start') { point = valid[0]; label = `Điểm đầu · ${point.h.toFixed(1)} m`; }
    if (kind === 'max') { point = valid.reduce((a, b) => (b.h > a.h ? b : a)); label = `Cao nhất · ${point.h.toFixed(1)} m · km ${point.km.toFixed(2)}`; }
    if (kind === 'min') { point = valid.reduce((a, b) => (b.h < a.h ? b : a)); label = `Thấp nhất · ${point.h.toFixed(1)} m · km ${point.km.toFixed(2)}`; }
    if (kind === 'slope') {
        const i = profileState.slopeIndex || 1;
        const a = valid[i - 1];
        const b = valid[i];
        const slope = Math.abs(b.h - a.h) / Math.max(1e-6, (b.km - a.km) * 1000) * 100;
        point = { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2, km: (a.km + b.km) / 2, h: (a.h + b.h) / 2 };
        label = `Dốc nhất · ${slope.toFixed(1)} % · km ${point.km.toFixed(2)}`;
    }
    if (!point) return;
    if (!profileMarkLayer) profileMarkLayer = L.layerGroup().addTo(map);
    profileMarkLayer.clearLayers();
    L.circleMarker([point.lat, point.lng], { radius: 7, color: '#fff', weight: 2, fillColor: '#d64545', fillOpacity: 1 })
        .bindTooltip(label, { permanent: true, direction: 'top', className: 'measure-label', offset: [0, -8] })
        .addTo(profileMarkLayer);
    map.panTo([point.lat, point.lng]);
}
const _clearTerrainProfileV3 = window.clearTerrainProfile;
window.clearTerrainProfile = function(resetChart = true) {
    _clearTerrainProfileV3(resetChart);
    if (profileMarkLayer) profileMarkLayer.clearLayers();
    profileState.valid = null;
    const marks = document.getElementById('profile-marks');
    if (marks) marks.hidden = true;
};
window.clearMapGraphics = function() {
    window.clearMeasure();
    window.clearTerrainProfile();
    if (measurementLayers && measurementLayers.length) window.clearDistanceMeasure();
    if (drawnLayers && drawnLayers.length) window.clearAllDrawings();
    showToast('Đã xóa đo đạc, mặt cắt và hình vẽ.');
};

/* ---------- 11. Identify actions (copy / survey point / literature) ---------- */
function renderIdentifyActions(body, latlng) {
    const row = el('div', 'identify-actions');
    const copy = el('button', 'ui-btn', 'Sao chép');
    copy.type = 'button';
    copy.addEventListener('click', async () => {
        const text = `${latlng.lat.toFixed(6)}, ${latlng.lng.toFixed(6)}`;
        try { await navigator.clipboard.writeText(text); showToast(`Đã sao chép ${text}`); } catch (error) { showToast(text); }
    });
    const survey = el('button', 'ui-btn', 'Điểm khảo sát');
    survey.type = 'button';
    survey.addEventListener('click', () => openPoiForm(latlng));
    row.append(copy, survey);
    const ids = identifyKeywordIds();
    if (ids.length) {
        const literature = el('button', 'ui-btn ui-btn-primary', 'Bài báo');
        literature.type = 'button';
        literature.title = 'Tìm bài báo liên quan đến vị trí này';
        literature.addEventListener('click', () => window.openLiterature(ids, 'điểm vừa bấm'));
        row.appendChild(literature);
    }
    body.appendChild(row);
}
function identifyKeywordIds() {
    const ids = [];
    if (identifyState.zone !== null && identifyState.zone !== undefined) ids.push(...(KW_BY_ZONE[identifyState.zone] || []));
    environmentalOverlays.filter(config => config.visible && config.catalogKey).forEach(config => ids.push(...(KW_BY_CATALOG[config.catalogKey] || [])));
    return [...new Set(ids)].slice(0, 3);
}

/* ---------- 12. Zoning result: summary first, details folded ---------- */
function makeResultGroup(title, hint, nodes, open = false) {
    const group = el('details', 'ui-group ui-group-flat');
    group.open = open;
    const summary = el('summary');
    const text = el('span', 'ui-group-text');
    text.append(el('span', 'ui-group-title', title));
    if (hint) text.append(el('span', 'ui-group-hint', hint));
    summary.append(text, el('span', 'ui-group-chevron'));
    const body = el('div', 'ui-group-body');
    nodes.filter(Boolean).forEach(node => body.appendChild(node));
    group.append(summary, body);
    return group;
}
const _renderZoningResultV3 = renderZoningResult;
renderZoningResult = function(result) {
    _renderZoningResultV3(result);
    const box = document.getElementById('zoning-result');
    if (!box) return;
    const meta = box.querySelector(':scope > p.monitor-method');
    const tables = [...box.querySelectorAll(':scope > table.zone-table')];
    const usefulTitle = box.querySelector(':scope > h4.zoning-subtitle');
    const rankNote = usefulTitle ? usefulTitle.nextElementSibling?.nextElementSibling : null;
    const blocks = [...box.querySelectorAll(':scope > .conclusion-block')];
    const rules = box.querySelector(':scope > details.environment-sources');
    const actions = box.querySelector(':scope > .workspace-button-row');
    const { totals, insideKm2 } = summarizeZones(result.grid, result.classified);
    const ranked = ZONES.map(zone => ({ zone, km2: totals.get(zone.code).km2 })).filter(item => item.km2 > 0).sort((a, b) => b.km2 - a.km2);

    const summary = el('section', 'zoning-summary');
    const head = el('div', 'zoning-summary-head');
    head.append(el('strong', '', `Năm ${result.year}${result.change ? ` · so với ${result.change.yearB}` : ''}`), el('span', '', `${fmtKm2(insideKm2)} km² · ${result.insideCount} ô`));
    summary.appendChild(head);
    const bar = el('div', 'zone-bar');
    bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', ranked.map(item => `${item.zone.name} ${(item.km2 / insideKm2 * 100).toFixed(1)}%`).join(', '));
    ranked.forEach(item => {
        const part = el('span');
        part.style.width = `${item.km2 / insideKm2 * 100}%`;
        part.style.background = item.zone.color;
        part.title = `${item.zone.name}: ${(item.km2 / insideKm2 * 100).toFixed(1)}%`;
        bar.appendChild(part);
    });
    summary.appendChild(bar);
    const top = el('div', 'zone-top');
    ranked.filter(item => item.zone.code !== 0).slice(0, 3).forEach(item => {
        const tile = el('div', 'zone-top-tile');
        tile.style.setProperty('--zone-color', item.zone.color);
        tile.append(el('span', 'zone-top-pct', `${(item.km2 / insideKm2 * 100).toFixed(1)}%`), el('strong', '', item.zone.name), el('span', '', `${fmtKm2(item.km2)} km²`));
        top.appendChild(tile);
    });
    summary.appendChild(top);
    if (rankNote) { rankNote.classList.add('zoning-key-sentence'); summary.appendChild(rankNote); }
    if (result.change) summary.appendChild(el('p', 'zoning-key-sentence', `${fmtKm2(result.change.changedKm2)} km² đổi vùng giữa ${result.change.yearB} và ${result.year}. Xem chi tiết ở “Biến động”.`));
    const buttonRow = el('div', 'zoning-summary-actions');
    if (actions) [...actions.children].forEach(child => buttonRow.appendChild(child));
    const zoneIds = [...new Set(ranked.filter(item => item.zone.code > 0).slice(0, 3).flatMap(item => KW_BY_ZONE[item.zone.code] || []))];
    const literature = el('button', 'environment-small-btn is-primary', 'Bài báo liên quan');
    literature.type = 'button';
    literature.addEventListener('click', () => window.openLiterature(['zoning', ...zoneIds].slice(0, 3), 'kết quả phân vùng'));
    buttonRow.appendChild(literature);
    summary.appendChild(buttonRow);
    actions?.remove();

    const usefulHelp = el('p', 'monitor-method', '“Quyết định trực tiếp”: tỷ lệ ô mà lớp này là điều kiện gán vùng. “Đổi vùng nếu bỏ lớp”: chạy lại không có lớp đó, đếm số ô đổi vùng. Lớp có số này lớn là lớp có lợi nhất cho khu vực.');
    const screening = blocks.find(block => block.classList.contains('is-screening'));
    const computed = blocks.find(block => block.classList.contains('is-computed'));
    usefulTitle?.remove();
    const groups = [
        makeResultGroup('Diện tích từng vùng', 'km², %, Δ', [tables[0]]),
        makeResultGroup('Lớp nào có lợi hơn?', 'đóng góp của từng lớp đầu vào', [tables[1], usefulHelp], true),
        screening ? makeResultGroup('Khu vực cần ưu tiên', 'sàng lọc theo quy tắc', [screening]) : null,
        computed ? makeResultGroup('Biến động giữa hai năm', 'ma trận chuyển vùng', [computed]) : null,
        makeResultGroup('Quy tắc & dữ liệu đã dùng', 'để ghi vào báo cáo', [meta, rules ? [...rules.children].find(node => node.tagName === 'OL') : null])
    ];
    rules?.remove();
    box.replaceChildren(summary, ...groups.filter(Boolean));
    bumpKeywords(zoneIds, `phân vùng ${result.year}`, 3);
    if (result.change) bumpKeywords(['lucc'], 'biến động phân vùng', 3);
};

/* Legend: zoning layer shows its zone colours */
const _renderMapLegendV3 = renderMapLegend;
renderMapLegend = function() {
    _renderMapLegendV3();
    const body = document.getElementById('map-legend-body');
    if (!body) return;
    const visible = environmentalOverlays.filter(config => config.visible && config.role !== 'basemap').reverse();
    const rows = [...body.querySelectorAll('.map-legend-row')];
    visible.forEach((config, index) => {
        if (config.source !== 'zoning' || !rows[index] || !zoningState.result) return;
        const { totals } = summarizeZones(zoningState.result.grid, zoningState.result.classified);
        const list = el('div', 'legend-zones');
        ZONES.filter(zone => totals.get(zone.code).cells).forEach(zone => {
            const item = el('span', 'legend-zone');
            const swatch = el('i');
            swatch.style.background = zone.color;
            item.append(swatch, document.createTextNode(zone.name));
            list.appendChild(item);
        });
        rows[index].after(list);
    });
};

/* ---------- 13. Monitor conclusions: numbers first, the rest folded ---------- */
const _renderPurposeConclusionsV3 = renderPurposeConclusions;
renderPurposeConclusions = function() {
    _renderPurposeConclusionsV3();
    syncPurposeTiles();
    const box = document.getElementById('monitor-conclusions');
    if (!box) return;
    const screening = box.querySelector(':scope > .conclusion-block.is-screening');
    const checks = box.querySelector(':scope > .conclusion-block.is-checks');
    const caption = box.querySelector(':scope > .phase-table-caption');
    const table = caption ? caption.nextElementSibling : null;
    const computed = box.querySelector(':scope > .conclusion-block.is-computed');
    if (!computed) {
        box.insertBefore(el('p', 'ui-empty', 'Chưa có kết luận có số liệu. Chọn mục đích ở bước 1 rồi bấm “Nạp lớp & phân tích”.'), screening);
    }
    const wrap = (nodes, title, hint, open) => {
        const group = makeResultGroup(title, hint, [], open);
        nodes[0].before(group);
        nodes.forEach(node => group.querySelector('.ui-group-body').appendChild(node));
    };
    if (screening) wrap([screening], 'Nhận định sàng lọc', 'gợi ý so sánh, việc nên làm tiếp', !computed);
    if (checks) wrap([checks], 'Cần kiểm tra trước khi dùng', 'giới hạn của dữ liệu', false);
    if (caption && table) wrap([caption, table], 'Độ phủ dữ liệu theo giai đoạn', '2000–2009 · 2010–2019 · 2020–nay', false);
    const key = document.getElementById('monitor-purpose')?.value;
    if (KW_BY_PURPOSE[key]) {
        const literature = el('button', 'ui-btn-text', 'Tìm bài báo cho mục đích này →');
        literature.type = 'button';
        literature.addEventListener('click', () => window.openLiterature(KW_BY_PURPOSE[key], 'mục đích giám sát'));
        box.appendChild(literature);
    }
};
window.renderPurposeConclusions = renderPurposeConclusions;

/* ---------- 14. Keyword detection ---------- */
const KW_LIB = {
    gis: ['GIS', 'GIS'],
    mapping: ['Thành lập bản đồ chuyên đề', 'thematic mapping GIS'],
    cartography: ['Biên tập bản đồ', 'cartographic design'],
    accuracy: ['Đánh giá độ chính xác bản đồ', 'map accuracy assessment'],
    interpolation: ['Nội suy không gian', 'spatial interpolation kriging'],
    projection: ['Phép chiếu bản đồ', 'map projection transverse Mercator'],
    geology: ['Bản đồ địa chất môi trường', 'environmental geology mapping'],
    urbangeo: ['Địa chất đô thị', 'urban geology mapping'],
    imagery: ['Ảnh viễn thám', 'satellite remote sensing imagery'],
    landcover: ['Phân loại lớp phủ đất', 'land cover classification remote sensing'],
    lucc: ['Biến động sử dụng đất', 'land use land cover change detection'],
    ndvi: ['Chỉ số thực vật NDVI', 'NDVI vegetation monitoring'],
    forest: ['Biến động rừng', 'forest cover change'],
    mangrove: ['Rừng ngập mặn', 'mangrove mapping remote sensing'],
    shoreline: ['Biến động đường bờ', 'shoreline change analysis'],
    flood: ['Ngập lụt', 'flood mapping GIS'],
    slr: ['Nước biển dâng', 'sea level rise coastal vulnerability'],
    tide: ['Trạm triều, mực nước', 'tide gauge sea level trend'],
    datum: ['Mặt chuẩn cao độ', 'vertical datum'],
    dem: ['Mô hình số độ cao (DEM)', 'digital elevation model'],
    lowland: ['Vùng thấp ven biển', 'low elevation coastal zone'],
    wetland: ['Đất ngập nước', 'coastal wetland mapping'],
    surfacewater: ['Mặt nước bề mặt', 'surface water dynamics'],
    urban: ['Đô thị hóa', 'urban expansion remote sensing'],
    uhi: ['Đảo nhiệt đô thị', 'urban heat island land surface temperature'],
    population: ['Mật độ dân số', 'population density mapping'],
    sst: ['Nhiệt độ mặt nước biển', 'sea surface temperature'],
    chl: ['Diệp lục, chất lượng nước', 'chlorophyll-a water quality remote sensing'],
    bathy: ['Địa hình đáy biển', 'bathymetry'],
    air: ['Ô nhiễm không khí', 'aerosol optical depth air pollution'],
    fire: ['Cháy, điểm nóng', 'active fire hotspot detection'],
    rain: ['Lượng mưa vệ tinh', 'satellite precipitation'],
    biodiversity: ['Đa dạng sinh học', 'biodiversity occurrence data'],
    zoning: ['Phân vùng môi trường', 'environmental zoning GIS'],
    suitability: ['Đánh giá thích nghi đất', 'land suitability multi-criteria GIS'],
    watershed: ['Rừng phòng hộ đầu nguồn', 'watershed protection forest'],
    degradation: ['Suy thoái đất', 'land degradation'],
    agriculture: ['Đất nông nghiệp', 'agricultural land mapping'],
    vn2000: ['Hệ tọa độ VN-2000', 'VN-2000 coordinate transformation'],
    profile: ['Mặt cắt địa hình', 'terrain profile'],
    earthquake: ['Động đất', 'earthquake seismicity'],
    osm: ['Dữ liệu OpenStreetMap', 'OpenStreetMap data quality'],
    coastal_infra: ['Công trình ven biển', 'coastal engineering site selection GIS'],
    aquaculture: ['Nuôi trồng thủy sản', 'aquaculture pond mapping'],
    salt: ['Ruộng muối', 'salt pan mapping'],
    protected: ['Khu bảo tồn', 'protected area management']
};
const KW_BY_CATALOG = {
    modis: ['imagery'], viirs: ['imagery'], 'ndvi-monthly': ['ndvi'], ndvi: ['ndvi'], landcover: ['landcover', 'lucc'], flood: ['flood'],
    'jrc-occurrence': ['surfacewater'], 'jrc-change': ['surfacewater', 'shoreline'], sst: ['sst'], chlorophyll: ['chl'], gebco: ['bathy', 'dem'],
    temperature: ['uhi'], 'lst-monthly': ['uhi'], precip: ['rain'], aod: ['air'], fires: ['fire'], 'fires-viirs': ['fire'], population: ['population']
};
const KW_BY_SOURCE = { psmsl: ['tide', 'slr'], ioc: ['tide'], gbif: ['biodiversity'], usgs: ['earthquake'], zoning: ['zoning'], osm: ['osm'] };
const KW_BY_ZONE = { 1: ['surfacewater'], 2: ['wetland'], 3: ['lowland', 'slr'], 4: ['urban'], 5: ['watershed'], 6: ['forest'], 7: ['agriculture'], 8: ['lucc'], 9: ['degradation'] };
const KW_BY_PURPOSE = { mangrove: ['mangrove', 'shoreline'], flood: ['flood', 'slr', 'tide'], marine: ['sst', 'chl'], 'coastal-design': ['coastal_infra', 'slr', 'datum'], urban: ['urban', 'uhi', 'population'], air: ['air', 'fire'] };
const KW_BY_OSM = { mangrove: ['mangrove'], aquaculture: ['aquaculture'], salt: ['salt'], wetland: ['wetland'], protected: ['protected'] };
const MAPPING_TOPICS = ['mapping', 'geology', 'urbangeo', 'landcover', 'accuracy', 'interpolation', 'cartography', 'projection'];

const keywordEvents = [];
const keywordState = { selected: new Set(), userEdited: false, vietnam: true, queryDirty: false };
function bumpKeywords(ids, from, weight = 1) {
    (ids || []).forEach(id => { if (KW_LIB[id]) keywordEvents.push({ id, from, weight, t: Date.now() }); });
    if (keywordEvents.length > 200) keywordEvents.splice(0, keywordEvents.length - 200);
    if (currentTabV4 === 'research') refreshKeywordChips();
}
function layerKeywordIds(config) {
    if (config.catalogKey && KW_BY_CATALOG[config.catalogKey]) return KW_BY_CATALOG[config.catalogKey];
    if (config.source && KW_BY_SOURCE[config.source]) return KW_BY_SOURCE[config.source];
    return [];
}
function collectKeywords() {
    const scores = new Map();
    const add = (id, weight, from, t = 0) => {
        if (!KW_LIB[id]) return;
        const entry = scores.get(id) || { id, score: 0, from: new Set(), t: 0 };
        entry.score += weight;
        entry.from.add(from);
        entry.t = Math.max(entry.t, t);
        scores.set(id, entry);
    };
    environmentalOverlays.filter(config => config.role !== 'basemap').forEach(config => {
        layerKeywordIds(config).forEach(id => add(id, config.visible ? 3 : 1.5, `lớp “${config.name}”`));
    });
    if (zoningState.result) {
        const result = zoningState.result;
        const { totals } = summarizeZones(result.grid, result.classified);
        add('zoning', 3, `phân vùng ${result.year}`);
        ZONES.filter(zone => zone.code > 0).map(zone => ({ zone, km2: totals.get(zone.code).km2 })).filter(item => item.km2 > 0)
            .sort((a, b) => b.km2 - a.km2).slice(0, 3)
            .forEach((item, rank) => (KW_BY_ZONE[item.zone.code] || []).forEach(id => add(id, 4 - rank, `vùng “${item.zone.name}”`)));
        if (result.change) add('lucc', 3, `biến động ${result.change.yearB}→${result.year}`);
    }
    const purpose = document.getElementById('monitor-purpose')?.value;
    if (purpose && (currentTabV4 === 'monitor' || keywordEvents.some(event => event.from === 'mục đích giám sát'))) {
        (KW_BY_PURPOSE[purpose] || []).forEach(id => add(id, 3, 'mục đích giám sát'));
    }
    if (typeof osmThemeResults !== 'undefined') osmThemeResults.forEach((value, key) => (KW_BY_OSM[key] || []).forEach(id => add(id, 3, `OSM ${value.label}`)));
    if (typeof tideSeriesResults !== 'undefined' && tideSeriesResults.size) { add('tide', 2, 'chuỗi trạm triều'); add('slr', 2, 'chuỗi trạm triều'); }
    const now = Date.now();
    keywordEvents.forEach(event => {
        const ageMin = (now - event.t) / 60000;
        add(event.id, event.weight * Math.pow(0.8, ageMin / 10), event.from, event.t);
    });
    return [...scores.values()].sort((a, b) => b.score - a.score || b.t - a.t);
}
function keywordQuery() {
    const ids = [...keywordState.selected].slice(0, 3);
    const parts = ids.map(id => KW_LIB[id][1]);
    if (keywordState.vietnam) parts.push('Vietnam');
    return parts.join(' ');
}
function renderChip(id, label, title, on, onClick, extraClass = '') {
    const chip = el('button', `kw-chip${on ? ' is-on' : ''}${extraClass ? ` ${extraClass}` : ''}`);
    chip.type = 'button';
    chip.setAttribute('aria-pressed', String(on));
    chip.title = title;
    chip.append(el('span', '', label));
    chip.addEventListener('click', onClick);
    return chip;
}
function toggleKeyword(id) {
    keywordState.userEdited = true;
    if (keywordState.selected.has(id)) keywordState.selected.delete(id);
    else keywordState.selected.add(id);
    keywordState.queryDirty = false;
    refreshKeywordChips();
    const input = document.getElementById('lit-query');
    if (input) input.value = keywordQuery();
}
window.refreshKeywordChips = function() {
    const box = document.getElementById('kw-chips');
    const topics = document.getElementById('kw-topics');
    if (!box) return;
    const ranked = collectKeywords().slice(0, 10);
    if (!keywordState.userEdited) {
        keywordState.selected = new Set(ranked.slice(0, 2).map(item => item.id));
        if (!keywordState.selected.size) keywordState.selected.add('mapping');
    }
    box.replaceChildren();
    if (!ranked.length) box.appendChild(el('p', 'ui-empty', 'Chưa nhận được từ khóa nào. Hãy bật một lớp, chạy phân vùng hoặc chọn mục đích giám sát.'));
    ranked.forEach(item => {
        const [vi, en] = KW_LIB[item.id];
        box.appendChild(renderChip(item.id, vi, `Tiếng Anh: ${en}\nNhận từ: ${[...item.from].join('; ')}`, keywordState.selected.has(item.id), () => toggleKeyword(item.id)));
    });
    box.appendChild(renderChip('vietnam', 'Việt Nam', 'Thêm “Vietnam” vào câu tìm', keywordState.vietnam, () => {
        keywordState.vietnam = !keywordState.vietnam;
        refreshKeywordChips();
        const input = document.getElementById('lit-query');
        if (input) input.value = keywordQuery();
    }, 'kw-region'));
    if (topics) {
        topics.replaceChildren();
        MAPPING_TOPICS.forEach(id => {
            const [vi, en] = KW_LIB[id];
            topics.appendChild(renderChip(id, vi, `Tiếng Anh: ${en}`, keywordState.selected.has(id), () => toggleKeyword(id), 'kw-topic'));
        });
    }
    const input = document.getElementById('lit-query');
    if (input && !keywordState.queryDirty) input.value = keywordQuery();
};
window.openLiterature = function(ids, from) {
    const valid = (ids || []).filter(id => KW_LIB[id]);
    bumpKeywords(valid, from, 3);
    keywordState.selected = new Set(valid.length ? valid : ['mapping']);
    keywordState.userEdited = true;
    keywordState.queryDirty = false;
    window.switchMainTab('research');
    window.searchLiterature();
};

/* ---------- 15. Literature search: OpenAlex first, Crossref as fallback ---------- */
const literatureCache = new Map();
let literatureResults = [];
let literatureSaved = storageGet('webgis-lit-saved', []);
function stripTags(value) {
    const text = String(value || '').replace(/<[^>]*>/g, '');
    try { return new DOMParser().parseFromString(text, 'text/html').documentElement.textContent || text; } catch (error) { return text; }
}
function openAlexUrl(query, from, sort, oaOnly) {
    const params = new URLSearchParams({
        search: query,
        'per-page': '10',
        filter: `from_publication_date:${from}-01-01${oaOnly ? ',open_access.is_oa:true' : ''}`,
        select: 'id,doi,display_name,publication_year,cited_by_count,primary_location,open_access,authorships,type'
    });
    if (sort === 'cited') params.set('sort', 'cited_by_count:desc');
    if (sort === 'recent') params.set('sort', 'publication_date:desc');
    return `https://api.openalex.org/works?${params}`;
}
function crossrefUrl(query, from, sort) {
    const params = new URLSearchParams({
        'query.bibliographic': query,
        rows: '10',
        filter: `from-pub-date:${from}`,
        select: 'DOI,title,issued,container-title,author,is-referenced-by-count,URL,type'
    });
    if (sort === 'cited') { params.set('sort', 'is-referenced-by-count'); params.set('order', 'desc'); }
    if (sort === 'recent') { params.set('sort', 'published'); params.set('order', 'desc'); }
    return `https://api.crossref.org/works?${params}`;
}
function normalizeOpenAlex(data) {
    return (data.results || []).map(work => ({
        title: stripTags(work.display_name) || '(không có tiêu đề)',
        year: work.publication_year || '',
        venue: work.primary_location?.source?.display_name || '',
        authors: (work.authorships || []).map(item => item.author?.display_name).filter(Boolean),
        doi: work.doi ? work.doi.replace(/^https?:\/\/doi\.org\//i, '') : '',
        url: safeHttpUrl(work.doi) || safeHttpUrl(work.primary_location?.landing_page_url) || safeHttpUrl(work.id),
        cited: work.cited_by_count ?? null,
        oaUrl: work.open_access?.is_oa ? safeHttpUrl(work.open_access.oa_url) : null,
        source: 'OpenAlex',
        total: data.meta?.count
    }));
}
function normalizeCrossref(data) {
    const items = data.message?.items || [];
    return items.map(item => ({
        title: stripTags((item.title || [])[0]) || '(không có tiêu đề)',
        year: item.issued?.['date-parts']?.[0]?.[0] || '',
        venue: stripTags((item['container-title'] || [])[0] || ''),
        authors: (item.author || []).map(author => [author.given, author.family].filter(Boolean).join(' ') || author.name).filter(Boolean),
        doi: item.DOI || '',
        url: safeHttpUrl(item.URL) || (item.DOI ? `https://doi.org/${encodeURIComponent(item.DOI)}` : null),
        cited: item['is-referenced-by-count'] ?? null,
        oaUrl: null,
        source: 'Crossref',
        total: data.message?.['total-results']
    }));
}
function citationText(work) {
    const names = work.authors.slice(0, 3).map(name => {
        const parts = name.trim().split(/\s+/);
        const family = parts.pop();
        return `${family}${parts.length ? `, ${parts.map(part => `${part[0]}.`).join(' ')}` : ''}`;
    });
    const authors = names.length ? `${names.join(', ')}${work.authors.length > 3 ? ', et al.' : ''}` : '[Không rõ tác giả]';
    return `${authors} (${work.year || 'n.d.'}). ${work.title}.${work.venue ? ` ${work.venue}.` : ''}${work.doi ? ` https://doi.org/${work.doi}` : ''}`;
}
function renderLiteratureCard(work, savedList) {
    const item = el('li', 'lit-card');
    const titleLink = el('a', 'lit-title', work.title);
    if (work.url) { titleLink.href = work.url; titleLink.target = '_blank'; titleLink.rel = 'noopener noreferrer'; }
    const authors = work.authors.length ? `${work.authors.slice(0, 3).join(', ')}${work.authors.length > 3 ? ' và cộng sự' : ''}` : 'Không rõ tác giả';
    const meta = el('p', 'lit-meta', [authors, work.year, work.venue].filter(Boolean).join(' · '));
    const badges = el('div', 'lit-badges');
    if (work.cited !== null && work.cited !== undefined) badges.appendChild(el('span', 'lit-badge', `${Number(work.cited).toLocaleString('vi-VN')} trích dẫn`));
    if (work.oaUrl) {
        const oa = el('a', 'lit-badge is-oa', 'Đọc miễn phí');
        oa.href = work.oaUrl; oa.target = '_blank'; oa.rel = 'noopener noreferrer';
        badges.appendChild(oa);
    }
    badges.appendChild(el('span', 'lit-badge is-source', work.source));
    const actions = el('div', 'lit-actions');
    const cite = el('button', 'ui-btn-text', 'Sao chép trích dẫn');
    cite.type = 'button';
    cite.addEventListener('click', async () => {
        const text = citationText(work);
        try { await navigator.clipboard.writeText(text); showToast('Đã sao chép trích dẫn (gợi ý dạng APA, kiểm tra lại trước khi nộp).'); } catch (error) { showToast(text); }
    });
    actions.appendChild(cite);
    if (savedList) {
        const remove = el('button', 'ui-btn-text', 'Bỏ khỏi danh mục');
        remove.type = 'button';
        remove.addEventListener('click', () => {
            literatureSaved = literatureSaved.filter(saved => saved.key !== work.key);
            storageSet('webgis-lit-saved', literatureSaved);
            renderSavedLiterature();
        });
        actions.appendChild(remove);
    } else {
        const key = work.doi || work.url || work.title;
        const already = literatureSaved.some(saved => saved.key === key);
        const save = el('button', 'ui-btn-text', already ? 'Đã lưu' : 'Lưu vào danh mục');
        save.type = 'button';
        save.disabled = already;
        save.addEventListener('click', () => {
            literatureSaved.push({ ...work, key, savedAt: new Date().toISOString() });
            storageSet('webgis-lit-saved', literatureSaved);
            save.textContent = 'Đã lưu';
            save.disabled = true;
            renderSavedLiterature();
        });
        actions.appendChild(save);
    }
    item.append(titleLink, meta, badges, actions);
    return item;
}
function renderSavedLiterature() {
    const list = document.getElementById('lit-saved');
    const count = document.getElementById('lit-saved-count');
    if (count) count.textContent = String(literatureSaved.length);
    if (!list) return;
    list.replaceChildren();
    if (!literatureSaved.length) list.appendChild(el('li', 'ui-empty', 'Chưa lưu bài nào. Bấm “Lưu vào danh mục” ở kết quả tìm kiếm.'));
    literatureSaved.forEach(work => list.appendChild(renderLiteratureCard(work, true)));
}
window.searchLiterature = async function() {
    const input = document.getElementById('lit-query');
    const status = document.getElementById('lit-status');
    const list = document.getElementById('lit-results');
    if (!input || !list) return;
    if (!input.value.trim()) input.value = keywordQuery();
    const query = input.value.trim();
    if (!query) return;
    const from = Math.max(1950, Math.min(new Date().getFullYear(), Number(document.getElementById('lit-from')?.value) || 2010));
    const sourceChoice = document.getElementById('lit-source')?.value || 'openalex';
    const sort = document.getElementById('lit-sort')?.value || 'relevance';
    const oaOnly = Boolean(document.getElementById('lit-oa')?.checked);
    const button = document.getElementById('lit-search');
    if (button) button.disabled = true;
    list.replaceChildren();
    if (status) status.textContent = `Đang tìm “${query}”…`;
    const attempts = sourceChoice === 'crossref'
        ? [['Crossref', crossrefUrl(query, from, sort), normalizeCrossref]]
        : [['OpenAlex', openAlexUrl(query, from, sort, oaOnly), normalizeOpenAlex], ['Crossref', crossrefUrl(query, from, sort), normalizeCrossref]];
    const errors = [];
    try {
        for (const [name, url, normalize] of attempts) {
            try {
                const data = literatureCache.get(url) || await fetchJsonWithTimeout(url, 15000);
                literatureCache.set(url, data);
                literatureResults = normalize(data);
                const total = literatureResults[0]?.total;
                if (status) {
                    status.textContent = literatureResults.length
                        ? `${name}: ${Number(total || literatureResults.length).toLocaleString('vi-VN')} kết quả, hiện 10 bài đầu (thứ tự theo ${sort === 'cited' ? 'số trích dẫn' : sort === 'recent' ? 'ngày xuất bản' : 'độ liên quan do nguồn tính'}).${errors.length ? ` ${errors.join('; ')}, đã chuyển sang ${name}.` : ''}${name === 'Crossref' && oaOnly ? ' Crossref không lọc được bài đọc miễn phí.' : ''}`
                        : `${name}: không có kết quả. Bỏ bớt từ khóa hoặc lùi “Từ năm”.`;
                }
                literatureResults.forEach(work => list.appendChild(renderLiteratureCard(work, false)));
                return;
            } catch (error) {
                errors.push(`${name} lỗi (${error.message})`);
            }
        }
        if (status) {
            status.textContent = `Không tìm được: ${errors.join('; ')}. Kiểm tra mạng rồi thử lại.`;
            const scholar = el('a', 'ui-btn-text', 'Mở cùng câu tìm trên Google Scholar →');
            scholar.href = `https://scholar.google.com/scholar?q=${encodeURIComponent(query)}`;
            scholar.target = '_blank';
            scholar.rel = 'noopener noreferrer';
            list.appendChild(el('li')).appendChild(scholar);
        }
    } finally {
        if (button) button.disabled = false;
    }
};
function bibtexEscape(value) { return String(value || '').replace(/[{}\\]/g, ''); }
window.exportSavedLiterature = function(kind) {
    if (!literatureSaved.length) { showToast('Danh mục đang trống.', 'warn'); return; }
    if (kind === 'csv') {
        const rows = [['Tác giả', 'Năm', 'Tiêu đề', 'Tạp chí / nguồn', 'DOI', 'Liên kết', 'Trích dẫn', 'Nguồn dữ liệu']];
        literatureSaved.forEach(work => rows.push([work.authors.join('; '), work.year, work.title, work.venue, work.doi, work.url || '', work.cited ?? '', work.source]));
        downloadText('tai-lieu-tham-khao.csv', toCsv(rows), 'text/csv');
        return;
    }
    const used = new Set();
    const entries = literatureSaved.map(work => {
        const family = (work.authors[0] || 'anon').trim().split(/\s+/).pop().normalize('NFD').replace(/[^A-Za-z]/g, '').toLowerCase() || 'anon';
        let key = `${family}${work.year || ''}`;
        while (used.has(key)) key += 'a';
        used.add(key);
        const fields = [
            ['title', `{${bibtexEscape(work.title)}}`],
            ['author', `{${bibtexEscape(work.authors.join(' and '))}}`],
            ['year', `{${work.year || ''}}`],
            ['journal', `{${bibtexEscape(work.venue)}}`],
            ...(work.doi ? [['doi', `{${bibtexEscape(work.doi)}}`]] : []),
            ...(work.url ? [['url', `{${work.url}}`]] : [])
        ];
        return `@article{${key},\n${fields.map(([name, value]) => `  ${name} = ${value}`).join(',\n')}\n}`;
    });
    downloadText('tai-lieu-tham-khao.bib', entries.join('\n\n'), 'application/x-bibtex');
};
window.clearSavedLiterature = function() {
    literatureSaved = [];
    storageSet('webgis-lit-saved', literatureSaved);
    renderSavedLiterature();
};

/* ---------- 16. API source table ---------- */
const API_SOURCES = [
    ['NASA GIBS', 'NASA EOSDIS', 'Ảnh MODIS/VIIRS, NDVI, lớp phủ IGBP, nhiệt bề mặt, SST, sol khí, điểm nóng, mưa IMERG', 'Trực tiếp, mỗi lần nạp lớp', 'https://nasa-gibs.github.io/gibs-api-docs/'],
    ['Copernicus DEM GLO-90', 'ESA / Copernicus, qua Open-Meteo', 'Cao độ DSM (EGM2008) cho điểm, mặt cắt, phân vùng', 'Trực tiếp, mỗi lần bấm', 'https://open-meteo.com/en/docs/elevation-api'],
    ['Open-Meteo', 'Open-Meteo', 'Mực nước, sóng mô hình; chất lượng không khí; thời tiết', 'Trực tiếp, mỗi lần bấm', 'https://open-meteo.com/'],
    ['JRC Global Surface Water', 'Trung tâm Nghiên cứu chung, Ủy ban châu Âu', 'Tần suất và thay đổi mặt nước 1984–2021', 'Trực tiếp (lớp tổng hợp)', 'https://global-surface-water.appspot.com/'],
    ['SEDAC GPWv4', 'NASA SEDAC / CIESIN', 'Mật độ dân số 2000–2020 (5 năm một mốc)', 'Trực tiếp qua NASA GIBS', 'https://sedac.ciesin.columbia.edu/data/collection/gpw-v4'],
    ['GEBCO', 'IHO–IOC GEBCO', 'Độ sâu đáy biển và địa hình', 'Trực tiếp (lớp tổng hợp)', 'https://www.gebco.net/'],
    ['PSMSL', 'Permanent Service for Mean Sea Level', 'Mực nước trung bình năm 7 trạm Việt Nam', 'Nhúng sẵn, đọc ngày 13/10/2026', 'https://psmsl.org/'],
    ['IOC Sea Level Monitoring', 'UNESCO-IOC', 'Trạm mực nước thời gian thực (liên kết trang trạm)', 'Liên kết', 'https://www.ioc-sealevelmonitoring.org/'],
    ['GBIF', 'Global Biodiversity Information Facility', 'Ghi nhận loài, thống kê theo năm', 'Trực tiếp, mỗi lần bấm', 'https://www.gbif.org/developer/summary'],
    ['OpenStreetMap / Overpass', 'Cộng đồng OSM', 'Rừng ngập mặn, ao nuôi, ruộng muối, khu bảo tồn; tìm địa điểm', 'Trực tiếp, có máy chủ dự phòng', 'https://wiki.openstreetmap.org/wiki/Overpass_API'],
    ['USGS Earthquake Hazards', 'Cục Khảo sát Địa chất Hoa Kỳ', 'Động đất M ≥ 2,5 trong 30 ngày', 'Trực tiếp, tự làm mới 10 phút', 'https://earthquake.usgs.gov/fdsnws/event/1/'],
    ['OpenAlex', 'OurResearch', 'Bài báo khoa học: tiêu đề, tác giả, trích dẫn, bản đọc miễn phí', 'Trực tiếp, mỗi lần tìm', 'https://developers.openalex.org/'],
    ['Crossref', 'Crossref', 'Metadata DOI của bài báo (nguồn dự phòng)', 'Trực tiếp, mỗi lần tìm', 'https://www.crossref.org/documentation/retrieve-metadata/rest-api/']
];
function renderApiSources() {
    const box = document.getElementById('api-source-table');
    if (!box) return;
    const table = el('table', 'zone-table api-table');
    const head = el('tr');
    ['Nguồn', 'Dữ liệu trong web', 'Cách lấy'].forEach(text => head.appendChild(el('th', '', text)));
    table.appendChild(head);
    API_SOURCES.forEach(([name, org, data, mode, url]) => {
        const row = el('tr');
        const nameCell = el('td');
        const link = el('a', '', name);
        link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer';
        nameCell.append(link, el('small', '', org));
        row.append(nameCell, el('td', '', data), el('td', '', mode));
        table.appendChild(row);
    });
    box.replaceChildren(table);
}

/* ---------- 17. USGS earthquakes, refreshed every 10 minutes while shown ---------- */
let usgsTimer = null;
function quakeColor(depthKm) {
    if (depthKm < 70) return '#c2410c';
    if (depthKm < 300) return '#e0a23b';
    return '#5b4bb3';
}
window.loadUsgsEarthquakes = async function(silent = false) {
    const status = document.getElementById('usgs-status');
    const end = new Date();
    const start = new Date(end.getTime() - 30 * 86400000);
    const params = new URLSearchParams({
        format: 'geojson', starttime: start.toISOString().slice(0, 10), minmagnitude: '2.5',
        minlatitude: '0', maxlatitude: '25', minlongitude: '97', maxlongitude: '120', orderby: 'time', limit: '500'
    });
    const url = `https://earthquake.usgs.gov/fdsnws/event/1/query?${params}`;
    if (status && !silent) status.textContent = 'Đang tải từ USGS…';
    try {
        const data = await fetchJsonWithTimeout(url, 20000);
        const previous = environmentalOverlays.find(config => config.source === 'usgs');
        const wasVisible = previous ? previous.visible : true;
        removeEnvironmentalSourceLayers('usgs');
        const features = (data.features || []).filter(feature => feature.geometry?.type === 'Point').map(feature => {
            const [lng, lat, depth] = feature.geometry.coordinates;
            const p = feature.properties || {};
            return {
                type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] },
                properties: {
                    'Độ lớn': Number(p.mag).toFixed(1), 'Nơi': p.place || '', 'Thời gian (giờ VN)': new Date(p.time).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }),
                    'Độ sâu (km)': Number(depth).toFixed(1), _mag: Number(p.mag), _depth: Number(depth), _url: safeHttpUrl(p.url)
                }
            };
        });
        const config = {
            id: ++environmentalOverlayId, name: 'USGS · Động đất 30 ngày (M ≥ 2,5)', category: 'hazard', type: 'geojson', source: 'usgs',
            sourceUrl: 'https://earthquake.usgs.gov/', date: '', period: `30 ngày · cập nhật ${end.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`,
            opacity: 95, visible: wasVisible, errors: 0, featureCount: features.length, featureLabel: 'trận', temporalEnabled: false, blendMode: 'normal',
            verticalDatum: 'Không áp dụng', crs: 'EPSG:4326', layer: null
        };
        configureEnvironmentalPane(config);
        config.sourceData = { type: 'FeatureCollection', features };
        config.layer = L.geoJSON(config.sourceData, {
            pane: config.paneName,
            pointToLayer: (feature, latlng) => L.circleMarker(latlng, {
                pane: config.paneName, radius: Math.max(3, 3 + (feature.properties._mag - 2.5) * 2.4), color: '#fff', weight: 1,
                fillColor: quakeColor(feature.properties._depth), fillOpacity: 0.85
            }),
            onEachFeature: (feature, layer) => {
                const p = feature.properties;
                const box = el('div', 'quake-popup');
                box.append(el('strong', '', `M ${p['Độ lớn']} · ${p['Nơi']}`), el('div', '', p['Thời gian (giờ VN)']), el('div', '', `Độ sâu ${p['Độ sâu (km)']} km`));
                if (p._url) {
                    const link = el('a', '', 'Trang sự kiện USGS');
                    link.href = p._url; link.target = '_blank'; link.rel = 'noopener noreferrer';
                    box.appendChild(link);
                }
                layer.bindPopup(box);
            }
        });
        config.bounds = features.length ? config.layer.getBounds() : null;
        registerEnvironmentalLayer(config);
        if (status) status.textContent = `${features.length} trận M ≥ 2,5 từ ${start.toLocaleDateString('vi-VN')} (USGS, cập nhật ${end.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}). Màu theo độ sâu: cam đậm < 70 km, vàng 70–300 km, tím > 300 km.`;
        if (!usgsTimer) {
            usgsTimer = setInterval(() => {
                if (environmentalOverlays.some(item => item.source === 'usgs')) window.loadUsgsEarthquakes(true);
                else { clearInterval(usgsTimer); usgsTimer = null; }
            }, 10 * 60 * 1000);
        }
        bumpKeywords(['earthquake'], 'động đất USGS', 2);
    } catch (error) {
        if (status) status.textContent = `Không tải được USGS (${error.message}). Thử lại sau.`;
        if (!silent) showToast(`USGS lỗi: ${error.message}`, 'warn');
    }
};

/* ---------- 18. Guide ---------- */
window.openGuide = function() {
    const guide = document.getElementById('guide');
    if (guide) guide.hidden = false;
    document.getElementById('guide-hint')?.setAttribute('hidden', '');
    guide?.querySelector('.tool-window-close')?.focus();
};
window.closeGuide = function() {
    const guide = document.getElementById('guide');
    if (guide) guide.hidden = true;
    storageSet('webgis-guide-seen', true);
};
window.dismissGuideHint = function() {
    document.getElementById('guide-hint')?.setAttribute('hidden', '');
    storageSet('webgis-guide-seen', true);
};

/* ---------- 19. Init ---------- */
window.addEventListener('DOMContentLoaded', () => {
    // Map corners: move Leaflet zoom, scale and attribution into the docks/status strip
    const zoom = document.querySelector('.leaflet-control-zoom');
    const zoomSlot = document.getElementById('map-toolbar-zoom');
    if (zoom && zoomSlot) zoomSlot.appendChild(zoom);
    const scale = document.querySelector('.leaflet-control-scale');
    const scaleSlot = document.getElementById('scale-slot');
    if (scale && scaleSlot) scaleSlot.appendChild(scale);
    const attribution = document.querySelector('.leaflet-control-attribution');
    const statusBar = document.getElementById('map-status-bar');
    if (attribution && statusBar) statusBar.insertBefore(attribution, document.getElementById('sb-details'));
    const fab = document.getElementById('fab-main-btn');
    const fabSlot = document.getElementById('mt-fab-slot');
    if (fab && fabSlot) {
        fab.classList.add('mt-btn', 'mt-fab');
        fab.title = 'Thêm điểm khảo sát';
        fab.setAttribute('aria-label', 'Thêm điểm khảo sát');
        fabSlot.appendChild(fab);
    }
    const identifyTitle = document.querySelector('#identify-panel .identify-head strong');
    if (identifyTitle) identifyTitle.textContent = 'Thông tin chi tiết điểm';
    ['dock-top-left', 'dock-top-right', 'dock-bottom', 'map-status-bar'].forEach(id => {
        const node = document.getElementById(id);
        if (node) { L.DomEvent.disableClickPropagation(node); L.DomEvent.disableScrollPropagation(node); }
    });

    bindSegmented(document.querySelector('.seg[data-target="zoning-extent"]'), button => {
        const select = document.getElementById('zoning-extent');
        if (select) select.value = button.dataset.value;
        updateZoningExtentHint();
    });
    bindSegmented(document.getElementById('measure-mode'), button => setMeasureMode(button.dataset.mode));
    document.getElementById('profile-marks')?.addEventListener('click', event => {
        const button = event.target.closest('button[data-mark]');
        if (button) placeProfileMark(button.dataset.mark);
    });
    map.on('click', handleMeasureClick);
    map.on('dblclick', handleMeasureDblClick);
    map.on('zoomend', () => { if (currentTabV4 === 'zoning') updateZoningExtentHint(); });
    updateZoningExtentHint();

    renderPurposeTiles();
    document.getElementById('monitor-purpose')?.addEventListener('change', () => {
        syncPurposeTiles();
        bumpKeywords(KW_BY_PURPOSE[document.getElementById('monitor-purpose').value] || [], 'mục đích giám sát', 2);
    });
    renderEnvironmentalCatalog();
    renderEnvironmentalOverlays();
    renderApiSources();
    renderSavedLiterature();
    refreshKeywordChips();

    const slider = document.getElementById('workspace-time-slider');
    if (slider) {
        slider.max = String(new Date().getFullYear());
        paintTimelineTrack();
        slider.addEventListener('change', () => syncNewLayerYear(Number(slider.value)));
        slider.addEventListener('input', () => syncNewLayerYear(Number(slider.value)));
    }
    document.getElementById('lit-query')?.addEventListener('input', () => { keywordState.queryDirty = true; });
    document.getElementById('lit-query')?.addEventListener('keydown', event => { if (event.key === 'Enter') window.searchLiterature(); });
    document.getElementById('lit-source')?.addEventListener('change', event => {
        const oa = document.getElementById('lit-oa');
        if (oa) { oa.disabled = event.target.value === 'crossref'; if (oa.disabled) oa.checked = false; }
    });
    document.getElementById('osm-theme')?.addEventListener('change', event => bumpKeywords(KW_BY_OSM[event.target.value] || [], 'chủ đề OSM', 1));
    document.querySelector('#tab-monitor .ui-group[data-group="datum"]')?.addEventListener('toggle', event => { if (event.target.open) bumpKeywords(['datum'], 'mặt chuẩn cao độ', 2); });
    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        if (!document.getElementById('guide')?.hidden) window.closeGuide();
        else if (!document.getElementById('bm-options')?.hidden) window.toggleBasemapSwitch(false);
    });
    document.addEventListener('click', event => {
        const sw = document.getElementById('basemap-switch');
        if (sw && !sw.contains(event.target)) window.toggleBasemapSwitch(false);
    });
    const coordButton = document.querySelector('#tab-coords button[onclick="convertCoordinates()"]');
    coordButton?.addEventListener('click', () => bumpKeywords(['vn2000', 'projection'], 'chuyển tọa độ', 2));

    if (!storageGet('webgis-guide-seen', false)) document.getElementById('guide-hint')?.removeAttribute('hidden');
    window.switchMainTab('location');
    updateBasemapSelection(currentLayer);
});

/* =====================================================================
   WEBGIS v5 · reference overlay above data layers, basemap failover notices,
   tile loading bar, share / print, climate-change monitor (ERA5 annual
   series, OLS with lag-1 autocorrelation correction, Mann–Kendall, Sen's
   slope, two-period comparison with Welch's t-test).
   ===================================================================== */

/* ---------- v5-1. Roads & place names drawn ABOVE the data layers ----------
   Basemaps live in basemapPane (z 200); every data layer gets its own pane at
   410 + index, so an opaque raster (NDVI, IGBP…) hid the street map completely.
   The reference overlay sits in referencePane (z 470): above data, below
   vectors' popups and markers (600+). */
const referenceOverlay = {
    mode: storageGet('webgis-ref-mode', 'auto'),
    roads: storageGet('webgis-ref-roads', true),
    labels: storageGet('webgis-ref-labels', true),
    opacity: storageGet('webgis-ref-opacity', 90),
    layers: null,
    shown: false,
    noticed: false,
    syncTimer: null
};

function buildReferenceLayers() {
    const pane = map.getPane('referencePane') || map.createPane('referencePane');
    pane.style.zIndex = '470';
    pane.style.pointerEvents = 'none';
    const roads = new FailoverTileLayer([
        { label: 'Esri World Transportation', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', options: { maxNativeZoom: 19, attribution: 'Esri, HERE, Garmin' } }
    ], { pane: 'referencePane', maxZoom: 20 });
    const labels = new FailoverTileLayer([
        { label: 'CARTO Voyager labels', url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager_only_labels/{z}/{x}/{y}{r}.png', options: { subdomains: 'abcd', maxNativeZoom: 20, attribution: `${OSM_ATTR} © CARTO` } },
        { label: 'Esri Boundaries & Places', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', options: { maxNativeZoom: 19, attribution: 'Esri' } }
    ], { pane: 'referencePane', maxZoom: 20 });
    referenceOverlay.layers = { roads, labels };
}

/* Hoàng Sa / Trường Sa labels: tile providers label them inconsistently, a
   Vietnamese map product should always show them. */
function addSovereigntyLabels() {
    const group = L.layerGroup();
    [
        ['Quần đảo Hoàng Sa', 16.45, 111.85],
        ['Quần đảo Trường Sa', 9.95, 114.35]
    ].forEach(([name, lat, lng]) => {
        L.marker([lat, lng], {
            pane: 'referencePane',
            interactive: false,
            keyboard: false,
            icon: L.divIcon({ className: 'sovereignty-label', html: `<span>${name}</span><small>(Việt Nam)</small>`, iconSize: null })
        }).addTo(group);
    });
    const sync = () => {
        if (map.getZoom() <= 9) group.addTo(map);
        else group.remove();
    };
    map.on('zoomend', sync);
    sync();
}

function referenceWanted() {
    if (referenceOverlay.mode === 'on') return true;
    if (referenceOverlay.mode === 'off') return false;
    const thematicRaster = environmentalOverlays.some(config => config.visible && config.role !== 'basemap' &&
        (config.type === 'wms' || config.type === 'xyz'));
    return thematicRaster || currentLayer === 'satellite';
}

function syncReferenceOverlay() {
    if (!map || !referenceOverlay.layers) return;
    const want = referenceWanted();
    const { roads, labels } = referenceOverlay.layers;
    [[roads, referenceOverlay.roads], [labels, referenceOverlay.labels]].forEach(([layer, enabled]) => {
        layer.setOpacity(referenceOverlay.opacity / 100);
        if (want && enabled) { if (!map.hasLayer(layer)) layer.addTo(map); }
        else if (map.hasLayer(layer)) map.removeLayer(layer);
    });
    const shown = want && (referenceOverlay.roads || referenceOverlay.labels);
    if (shown && !referenceOverlay.shown && referenceOverlay.mode === 'auto' && !referenceOverlay.noticed) {
        referenceOverlay.noticed = true;
        showToast('Đã phủ đường giao thông & địa danh lên trên lớp dữ liệu. Chỉnh ở nút “Nền” góc dưới phải.');
    }
    referenceOverlay.shown = shown;
    document.querySelectorAll('[data-ref-toggle]').forEach(button => {
        button.classList.toggle('is-on', shown);
        button.setAttribute('aria-pressed', String(shown));
    });
    document.querySelectorAll('#ref-mode button').forEach(button => {
        const on = button.dataset.mode === referenceOverlay.mode;
        button.classList.toggle('is-on', on);
        button.setAttribute('aria-checked', String(on));
    });
    const status = document.getElementById('ref-status');
    if (status) {
        status.textContent = referenceOverlay.mode === 'auto'
            ? `Tự động · ${shown ? 'đang hiện vì có lớp ảnh màu hoặc nền vệ tinh' : 'ẩn vì nền đã có đường phố'}.`
            : referenceOverlay.mode === 'on' ? 'Luôn hiện trên mọi lớp dữ liệu.' : 'Đã tắt.';
    }
    const badge = document.getElementById('bm-ref-badge');
    if (badge) badge.hidden = !shown;
}
function scheduleReferenceSync() {
    clearTimeout(referenceOverlay.syncTimer);
    referenceOverlay.syncTimer = setTimeout(syncReferenceOverlay, 30);
}
window.setReferenceMode = function(mode) {
    if (!['auto', 'on', 'off'].includes(mode)) return;
    referenceOverlay.mode = mode;
    referenceOverlay.noticed = true;
    storageSet('webgis-ref-mode', mode);
    syncReferenceOverlay();
};
/* Toolbar button: flip what the user currently sees */
window.toggleReferenceOverlay = function() {
    window.setReferenceMode(referenceOverlay.shown ? 'off' : 'on');
    showToast(referenceOverlay.shown ? 'Đường & địa danh: luôn hiện trên lớp dữ liệu.' : 'Đường & địa danh nổi: đã tắt.');
};

const _renderOverlaysV4 = renderEnvironmentalOverlays;
renderEnvironmentalOverlays = function() {
    _renderOverlaysV4();
    scheduleReferenceSync();
};

/* ---------- v5-2. Basemap provider failover notices + loading bar ---------- */
function watchBasemapProviders() {
    Object.entries(mapLayers).forEach(([key, layer]) => {
        layer.on('providerchange', event => {
            if (key === currentLayer) showToast(`Máy chủ ${event.from} không trả ảnh nền, đã chuyển sang ${event.to}.`, 'warn');
            updateMapStatus();
        });
    });
}

const tileLoadState = { pending: new Set(), timer: null };
function renderLoadBar() {
    const bar = document.getElementById('map-loadbar');
    if (!bar) return;
    clearTimeout(tileLoadState.timer);
    if (tileLoadState.pending.size) {
        // Short delay so cached tiles do not flash the bar
        tileLoadState.timer = setTimeout(() => { bar.hidden = false; }, 180);
    } else {
        bar.hidden = true;
    }
}
function hookLoadBar(layer) {
    if (!(layer instanceof L.GridLayer) || layer._loadBarHooked) return;
    layer._loadBarHooked = true;
    const id = L.stamp(layer);
    layer.on('loading', () => { tileLoadState.pending.add(id); renderLoadBar(); });
    layer.on('load remove', () => { tileLoadState.pending.delete(id); renderLoadBar(); });
}

/* ---------- v5-3. Share & print ---------- */
window.shareMapView = async function() {
    const url = window.location.href;
    if (window.location.protocol === 'file:') {
        showToast('Trang đang mở từ tệp trên máy; liên kết chỉ dùng được trên máy này. Đưa WebGIS lên máy chủ web để chia sẻ.', 'warn');
    }
    try {
        await navigator.clipboard.writeText(url);
        showToast('Đã sao chép liên kết khung nhìn (vị trí + mức zoom).');
    } catch (error) {
        window.prompt('Sao chép liên kết khung nhìn:', url);
    }
};
window.printMap = function() {
    const header = document.getElementById('print-header');
    if (header) {
        const center = map.getCenter();
        const visible = environmentalOverlays.filter(config => config.visible && config.role !== 'basemap').map(config => config.name);
        header.replaceChildren(
            el('strong', '', 'WebGIS Môi trường · Nam Trung Bộ'),
            el('span', '', `In lúc ${new Date().toLocaleString('vi-VN')} · tâm ${center.lat.toFixed(5)}, ${center.lng.toFixed(5)} (WGS 84) · zoom ${map.getZoom()}`),
            el('span', '', `Lớp: ${visible.length ? visible.join(' · ') : 'chỉ bản đồ nền'} · Năm đồng bộ: ${document.getElementById('workspace-time-slider')?.value || '—'}`)
        );
    }
    document.body.classList.add('is-printing');
    setTimeout(() => { map.invalidateSize(); setTimeout(() => window.print(), 400); }, 50);
};
window.addEventListener('afterprint', () => {
    document.body.classList.remove('is-printing');
    setTimeout(() => map.invalidateSize(), 50);
});

/* ---------- v5-4. Statistics (no library: kept small and testable) ---------- */
const climStats = {
    mean: values => values.reduce((sum, value) => sum + value, 0) / values.length,
    variance(values) {
        const m = climStats.mean(values);
        return values.reduce((sum, value) => sum + (value - m) ** 2, 0) / (values.length - 1);
    },
    logGamma(x) {
        // Lanczos approximation (g = 7, n = 9)
        const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
            12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
        if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - climStats.logGamma(1 - x);
        x -= 1;
        let a = c[0];
        const t = x + 7.5;
        for (let i = 1; i < 9; i += 1) a += c[i] / (x + i);
        return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
    },
    betacf(a, b, x) {
        // Continued fraction for the incomplete beta function (Numerical Recipes 6.4)
        const tiny = 1e-30;
        let c = 1;
        let d = 1 - (a + b) * x / (a + 1);
        if (Math.abs(d) < tiny) d = tiny;
        d = 1 / d;
        let h = d;
        for (let m = 1; m <= 200; m += 1) {
            const m2 = 2 * m;
            let aa = m * (b - m) * x / ((a + m2 - 1) * (a + m2));
            d = 1 + aa * d; if (Math.abs(d) < tiny) d = tiny;
            c = 1 + aa / c; if (Math.abs(c) < tiny) c = tiny;
            d = 1 / d; h *= d * c;
            aa = -(a + m) * (a + b + m) * x / ((a + m2) * (a + m2 + 1));
            d = 1 + aa * d; if (Math.abs(d) < tiny) d = tiny;
            c = 1 + aa / c; if (Math.abs(c) < tiny) c = tiny;
            d = 1 / d;
            const delta = d * c;
            h *= delta;
            if (Math.abs(delta - 1) < 3e-12) break;
        }
        return h;
    },
    betaInc(a, b, x) {
        if (x <= 0) return 0;
        if (x >= 1) return 1;
        const front = Math.exp(climStats.logGamma(a + b) - climStats.logGamma(a) - climStats.logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
        return x < (a + 1) / (a + b + 2) ? front * climStats.betacf(a, b, x) / a : 1 - front * climStats.betacf(b, a, 1 - x) / b;
    },
    /* Two-sided p-value of Student's t with df degrees of freedom */
    tPValue(t, df) {
        if (!Number.isFinite(t) || df <= 0) return NaN;
        return climStats.betaInc(df / 2, 0.5, df / (df + t * t));
    },
    /* t such that P(|T| > t) = alpha */
    tCritical(alpha, df) {
        let lo = 0;
        let hi = 200;
        for (let i = 0; i < 80; i += 1) {
            const mid = (lo + hi) / 2;
            if (climStats.tPValue(mid, df) > alpha) lo = mid; else hi = mid;
        }
        return (lo + hi) / 2;
    },
    normalP(z) {
        // Two-sided p from the standard normal, erf by Abramowitz & Stegun 7.1.26 (|error| < 1.5e-7)
        const x = Math.abs(z) / Math.SQRT2;
        const t = 1 / (1 + 0.3275911 * x);
        const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
        return 1 - erf;
    },
    /* OLS trend with the effective-sample-size correction for lag-1 autocorrelated residuals (Santer et al. 2000) */
    ols(xs, ys) {
        const n = xs.length;
        const mx = climStats.mean(xs);
        const my = climStats.mean(ys);
        let sxx = 0;
        let sxy = 0;
        xs.forEach((x, i) => { sxx += (x - mx) ** 2; sxy += (x - mx) * (ys[i] - my); });
        const slope = sxy / sxx;
        const intercept = my - slope * mx;
        const residuals = ys.map((y, i) => y - (intercept + slope * xs[i]));
        const ssr = residuals.reduce((sum, r) => sum + r * r, 0);
        const sst = ys.reduce((sum, y) => sum + (y - my) ** 2, 0);
        let num = 0;
        let den = 0;
        residuals.forEach((r, i) => { den += r * r; if (i > 0) num += r * residuals[i - 1]; });
        const r1 = den > 0 ? num / den : 0;
        const nEff = r1 > 0 ? n * (1 - r1) / (1 + r1) : n;
        const se = Math.sqrt(ssr / (n - 2) / sxx);
        const dfEff = Math.max(nEff - 2, 1);
        const seAdj = nEff > 2 ? se * Math.sqrt((n - 2) / dfEff) : se;
        const tc = climStats.tCritical(0.05, dfEff);
        return {
            slope, intercept, se, seAdj, r1, nEff, df: dfEff,
            r2: sst > 0 ? 1 - ssr / sst : 0,
            ciLow: slope - tc * seAdj,
            ciHigh: slope + tc * seAdj,
            p: seAdj > 0 ? climStats.tPValue(slope / seAdj, dfEff) : NaN
        };
    },
    /* Mann–Kendall test with tie correction; Sen's slope = median of pairwise slopes */
    mannKendall(xs, ys) {
        const n = ys.length;
        let s = 0;
        const slopes = [];
        for (let i = 0; i < n - 1; i += 1) {
            for (let j = i + 1; j < n; j += 1) {
                s += Math.sign(ys[j] - ys[i]);
                slopes.push((ys[j] - ys[i]) / (xs[j] - xs[i]));
            }
        }
        const ties = new Map();
        ys.forEach(value => ties.set(value, (ties.get(value) || 0) + 1));
        let tieTerm = 0;
        ties.forEach(t => { if (t > 1) tieTerm += t * (t - 1) * (2 * t + 5); });
        const varS = (n * (n - 1) * (2 * n + 5) - tieTerm) / 18;
        const z = varS > 0 ? (s > 0 ? (s - 1) / Math.sqrt(varS) : s < 0 ? (s + 1) / Math.sqrt(varS) : 0) : 0;
        slopes.sort((a, b) => a - b);
        const mid = Math.floor(slopes.length / 2);
        const sen = slopes.length % 2 ? slopes[mid] : (slopes[mid - 1] + slopes[mid]) / 2;
        return { s, z, p: varS > 0 ? climStats.normalP(z) : NaN, sen, tau: s / (n * (n - 1) / 2) };
    },
    /* Welch's two-sample t-test (unequal variances) */
    welch(a, b) {
        const ma = climStats.mean(a);
        const mb = climStats.mean(b);
        const va = climStats.variance(a) / a.length;
        const vb = climStats.variance(b) / b.length;
        const se = Math.sqrt(va + vb);
        const df = (va + vb) ** 2 / (va ** 2 / (a.length - 1) + vb ** 2 / (b.length - 1));
        const t = se > 0 ? (mb - ma) / se : 0;
        return { ma, mb, diff: mb - ma, t, df, p: se > 0 ? climStats.tPValue(t, df) : NaN };
    }
};
window.climStats = climStats;

/* ---------- v5-5. Climate monitor: data ---------- */
const CLIMATE_VARS = {
    tmean: { label: 'Nhiệt độ trung bình năm', short: 'Nhiệt độ TB', unit: '°C', kind: 'temp', digits: 2, agg: 'mean', field: 'temperature_2m_mean' },
    tmax: { label: 'Nhiệt độ tối cao trung bình năm', short: 'Tmax TB', unit: '°C', kind: 'temp', digits: 2, agg: 'mean', field: 'temperature_2m_max' },
    tmin: { label: 'Nhiệt độ tối thấp trung bình năm', short: 'Tmin TB', unit: '°C', kind: 'temp', digits: 2, agg: 'mean', field: 'temperature_2m_min' },
    hot35: { label: 'Số ngày nắng nóng (Tmax ≥ 35 °C)', short: 'Ngày nắng nóng', unit: 'ngày', kind: 'temp', digits: 1, agg: 'count', field: 'temperature_2m_max', test: value => value >= 35 },
    prcp: { label: 'Tổng lượng mưa năm', short: 'Lượng mưa năm', unit: 'mm', kind: 'wet', digits: 0, agg: 'sum', field: 'precipitation_sum', relative: true },
    rx1day: { label: 'Lượng mưa ngày lớn nhất năm (Rx1day)', short: 'Rx1day', unit: 'mm', kind: 'wet', digits: 1, agg: 'max', field: 'precipitation_sum', relative: true },
    rain50: { label: 'Số ngày mưa to trở lên (> 50 mm/ngày)', short: 'Ngày mưa to', unit: 'ngày', kind: 'wet', digits: 1, agg: 'count', field: 'precipitation_sum', test: value => value > 50 }
};
const CLIMATE_MODELS = {
    era5: { label: 'ERA5', cellDeg: 0.25, note: 'tái phân tích ECMWF, lưới 0,25°, nhất quán từ 1940' },
    era5_land: { label: 'ERA5-Land', cellDeg: 0.1, note: 'tái phân tích bề mặt đất ECMWF, lưới 0,1°, chỉ có giá trị trên đất liền, từ 1950' }
};
const CLIMATE_PLACES = [
    ['Quảng Ngãi', 15.1205, 108.7923],
    ['Quy Nhơn', 13.7765, 109.2237],
    ['Tuy Hòa', 13.0955, 109.3209],
    ['Nha Trang', 12.2388, 109.1967],
    ['Phan Rang', 11.5643, 108.9886],
    ['Phan Thiết', 10.9289, 108.1021],
    ['Buôn Ma Thuột', 12.6667, 108.0500],
    ['Đà Lạt', 11.9404, 108.4583]
];
const CLIMATE_NOW = new Date();
const CLIMATE_LAST_FULL_YEAR = CLIMATE_NOW.getFullYear() - 1;
const climateState = { location: null, data: null, annual: null, cache: new Map(), layer: null, running: false };

function isoDate(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function daysInYear(year) {
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365;
}

async function fetchClimateDaily(lat, lng, fromYear, toYear, model) {
    // ERA5 reaches the archive about 5 days late; ask only for days that exist
    const latest = new Date(CLIMATE_NOW.getTime() - 6 * 86400000);
    const end = new Date(Math.min(new Date(toYear, 11, 31).getTime(), latest.getTime()));
    const key = `${model}|${lat.toFixed(3)}|${lng.toFixed(3)}|${fromYear}|${isoDate(end)}`;
    if (climateState.cache.has(key)) return climateState.cache.get(key);
    const params = new URLSearchParams({
        latitude: lat.toFixed(4),
        longitude: lng.toFixed(4),
        start_date: `${fromYear}-01-01`,
        end_date: isoDate(end),
        daily: 'temperature_2m_mean,temperature_2m_max,temperature_2m_min,precipitation_sum',
        models: model,
        timezone: 'Asia/Bangkok'
    });
    const json = await fetchJsonWithTimeout(`https://archive-api.open-meteo.com/v1/archive?${params}`, 60000);
    if (!json?.daily?.time?.length) throw new Error(json?.reason || 'máy chủ không trả chuỗi ngày');
    climateState.cache.set(key, json);
    return json;
}

/* Daily → annual. A year enters the statistics only when ≥ 95 % of its days exist;
   sums and counts of such years are scaled by days/valid days. */
function aggregateClimate(json) {
    const daily = json.daily;
    const byYear = new Map();
    daily.time.forEach((time, index) => {
        const year = Number(time.slice(0, 4));
        if (!byYear.has(year)) byYear.set(year, []);
        byYear.get(year).push(index);
    });
    const rows = [];
    byYear.forEach((indices, year) => {
        const row = { year, values: {}, valid: {}, complete: {} };
        Object.entries(CLIMATE_VARS).forEach(([key, spec]) => {
            const series = daily[spec.field] || [];
            const values = indices.map(i => series[i]).filter(value => Number.isFinite(value));
            const total = daysInYear(year);
            const complete = values.length >= 0.95 * total;
            let value = null;
            if (values.length) {
                if (spec.agg === 'mean') value = climStats.mean(values);
                else if (spec.agg === 'max') value = Math.max(...values);
                else if (spec.agg === 'sum') value = values.reduce((sum, v) => sum + v, 0) * total / values.length;
                else if (spec.agg === 'count') value = values.filter(spec.test).length * total / values.length;
            }
            row.values[key] = value;
            row.valid[key] = values.length;
            row.complete[key] = complete;
        });
        rows.push(row);
    });
    return rows.sort((a, b) => a.year - b.year);
}

/* ---------- v5-6. Climate monitor: analysis ---------- */
function readClimatePeriods() {
    const read = id => Number(document.getElementById(id)?.value);
    return {
        a: [read('climate-a-from'), read('climate-a-to')],
        b: [read('climate-b-from'), read('climate-b-to')]
    };
}

function analyseClimate(rows, varKey, periods) {
    const spec = CLIMATE_VARS[varKey];
    const usable = rows.filter(row => row.complete[varKey] && Number.isFinite(row.values[varKey]));
    const years = usable.map(row => row.year);
    const values = usable.map(row => row.values[varKey]);
    if (usable.length < 10) return { error: `Chỉ có ${usable.length} năm đủ số liệu; cần ít nhất 10 năm để tính xu thế.` };
    const baseRows = usable.filter(row => row.year >= 1991 && row.year <= 2020);
    const baseline = baseRows.length >= 25
        ? { label: 'chuẩn khí hậu 1991–2020 (WMO)', mean: climStats.mean(baseRows.map(row => row.values[varKey])) }
        : { label: `trung bình ${years[0]}–${years[years.length - 1]} (chuỗi không phủ đủ 1991–2020)`, mean: climStats.mean(values) };
    const constant = values.every(value => value === values[0]);
    const ols = constant ? null : climStats.ols(years, values);
    const mk = constant ? null : climStats.mannKendall(years, values);
    const inPeriod = ([from, to]) => usable.filter(row => row.year >= from && row.year <= to).map(row => row.values[varKey]);
    const pa = inPeriod(periods.a);
    const pb = inPeriod(periods.b);
    const compare = pa.length >= 5 && pb.length >= 5 ? climStats.welch(pa, pb) : null;
    const sd = Math.sqrt(climStats.variance(values));
    return {
        spec, varKey, usable, years, values, baseline, ols, mk, constant, sd,
        periods, pa, pb, compare,
        excluded: rows.filter(row => !row.complete[varKey]).map(row => row.year)
    };
}

/* ---------- v5-7. Climate monitor: rendering ---------- */
function fmtNum(value, digits) {
    if (!Number.isFinite(value)) return '—';
    return value.toLocaleString('vi-VN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
function fmtSigned(value, digits) {
    if (!Number.isFinite(value)) return '—';
    return `${value > 0 ? '+' : value < 0 ? '−' : '±'}${fmtNum(Math.abs(value), digits)}`;
}
/* "p = 0,033" or "p < 0,001", ready to drop into a sentence */
function fmtP(p) {
    if (!Number.isFinite(p)) return 'p = —';
    return p < 0.001 ? 'p < 0,001' : `p = ${fmtNum(p, 3)}`;
}
function svgNode(tag, attrs = {}, text) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, String(value)));
    if (text !== undefined) node.textContent = text;
    return node;
}

/* Diverging ramp: blue → white → red for heat, brown → white → teal for wetness */
function climateColor(anomaly, limit, kind) {
    const stops = kind === 'wet'
        ? [[140, 81, 10], [247, 247, 247], [1, 102, 94]]
        : [[33, 102, 172], [247, 247, 247], [178, 24, 43]];
    const t = Math.max(-1, Math.min(1, limit > 0 ? anomaly / limit : 0));
    const [from, to] = t < 0 ? [stops[1], stops[0]] : [stops[1], stops[2]];
    const k = Math.abs(t);
    return `rgb(${from.map((c, i) => Math.round(c + (to[i] - c) * k)).join(',')})`;
}

function renderClimateStripes(result) {
    const { usable, baseline, spec, sd } = result;
    const width = 360;
    const height = 46;
    const first = usable[0].year;
    const last = usable[usable.length - 1].year;
    const step = width / (last - first + 1);
    const svg = svgNode('svg', { viewBox: `0 0 ${width} ${height}`, class: 'climate-stripes', role: 'img', 'aria-label': `Dải màu dị thường ${spec.short} ${first}–${last}` });
    const limit = 2.5 * sd;
    usable.forEach(row => {
        const anomaly = row.values[result.varKey] - baseline.mean;
        const rect = svgNode('rect', { x: ((row.year - first) * step).toFixed(2), y: 0, width: (step + 0.4).toFixed(2), height, fill: climateColor(anomaly, limit, spec.kind) });
        rect.appendChild(svgNode('title', {}, `${row.year}: ${fmtNum(row.values[result.varKey], spec.digits)} ${spec.unit} (${fmtSigned(anomaly, spec.digits)})`));
        svg.appendChild(rect);
    });
    return svg;
}

function renderClimateChart(result) {
    const { usable, baseline, spec, ols, periods, varKey } = result;
    const W = 360, H = 210, L = 38, R = 8, T = 18, B = 26;
    const first = usable[0].year;
    const last = Math.max(usable[usable.length - 1].year, ...result.excluded);
    const anomalies = usable.map(row => row.values[varKey] - baseline.mean);
    const partial = climateState.annual.filter(row => !row.complete[varKey] && Number.isFinite(row.values[varKey]) && row.year >= first);
    const all = [...anomalies, ...partial.map(row => row.values[varKey] - baseline.mean), 0];
    let lo = Math.min(...all);
    let hi = Math.max(...all);
    const pad = (hi - lo) * 0.12 || 1;
    lo -= pad; hi += pad;
    const span = last - first + 1;
    const x = year => L + (year - first) / span * (W - L - R);
    const bw = (W - L - R) / span;
    const y = value => T + (hi - value) / (hi - lo) * (H - T - B);
    const svg = svgNode('svg', { viewBox: `0 0 ${W} ${H}`, class: 'climate-chart', role: 'img', 'aria-label': `Biểu đồ dị thường ${spec.short} theo năm` });

    // Phase bands shared with the map timeline
    [[2000, 2009, 'p1'], [2010, 2019, 'p2'], [2020, last, 'p3']].forEach(([from, to, cls]) => {
        const a = Math.max(from, first);
        const b = Math.min(to, last);
        if (a > b) return;
        svg.appendChild(svgNode('rect', { x: x(a), y: T, width: x(b + 1) - x(a), height: H - T - B, class: `clim-band ${cls}` }));
    });
    // Comparison periods as brackets above the plot
    [['A', periods.a], ['B', periods.b]].forEach(([label, [from, to]]) => {
        const a = Math.max(from, first);
        const b = Math.min(to, last);
        if (a > b) return;
        svg.appendChild(svgNode('path', { d: `M${x(a) + 1} ${T - 3}V${T - 8}H${x(b + 1) - 1}V${T - 3}`, class: `clim-bracket is-${label.toLowerCase()}` }));
        svg.appendChild(svgNode('text', { x: (x(a) + x(b + 1)) / 2, y: T - 10, class: `clim-bracket-label is-${label.toLowerCase()}`, 'text-anchor': 'middle' }, `${label} ${from}–${to}`));
    });
    // Y grid
    const tickStep = (() => {
        const raw = (hi - lo) / 4;
        const mag = 10 ** Math.floor(Math.log10(raw));
        return [1, 2, 2.5, 5, 10].map(m => m * mag).find(m => m >= raw) || raw;
    })();
    const tickDigits = tickStep >= 1 ? 0 : Number.isInteger(Math.round(tickStep * 1e6) / 1e5) ? 1 : 2;
    for (let v = Math.ceil(lo / tickStep) * tickStep; v <= hi; v += tickStep) {
        svg.appendChild(svgNode('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: Math.abs(v) < tickStep / 1000 ? 'clim-zero' : 'clim-grid' }));
        svg.appendChild(svgNode('text', { x: L - 4, y: y(v) + 3, class: 'clim-axis', 'text-anchor': 'end' }, fmtSigned(Math.abs(v) < tickStep / 1000 ? 0 : v, tickDigits).replace('±', '')));
    }
    // X labels each decade
    for (let year = Math.ceil(first / 10) * 10; year <= last; year += 10) {
        svg.appendChild(svgNode('text', { x: x(year) + bw / 2, y: H - 9, class: 'clim-axis', 'text-anchor': 'middle' }, String(year)));
    }
    // Bars (complete years) and hatched bars (incomplete years)
    const bars = svgNode('g', { class: 'clim-bars' });
    const drawBar = (row, isPartial) => {
        const anomaly = row.values[varKey] - baseline.mean;
        const rect = svgNode('rect', {
            x: (x(row.year) + bw * 0.12).toFixed(2), width: Math.max(bw * 0.76, 1).toFixed(2),
            y: Math.min(y(anomaly), y(0)).toFixed(2), height: Math.max(Math.abs(y(anomaly) - y(0)), 0.8).toFixed(2),
            class: `clim-bar ${anomaly >= 0 ? 'is-pos' : 'is-neg'} is-${spec.kind}${isPartial ? ' is-partial' : ''}`,
            tabindex: 0, 'data-year': row.year
        });
        rect.appendChild(svgNode('title', {}, `${row.year}: ${fmtNum(row.values[varKey], spec.digits)} ${spec.unit} · dị thường ${fmtSigned(anomaly, spec.digits)} ${spec.unit}${isPartial ? ` · chưa đủ năm (${row.valid[varKey]} ngày), không đưa vào thống kê` : ''} · bấm để đưa bản đồ về năm này`));
        bars.appendChild(rect);
    };
    usable.forEach(row => drawBar(row, false));
    partial.forEach(row => drawBar(row, true));
    svg.appendChild(bars);
    // 11-year centred moving average
    const ma = usable.map((row, i) => {
        const window11 = usable.filter(other => Math.abs(other.year - row.year) <= 5);
        return window11.length >= 9 ? [row.year, climStats.mean(window11.map(other => other.values[varKey])) - baseline.mean] : null;
    }).filter(Boolean);
    if (ma.length > 1) svg.appendChild(svgNode('path', { d: ma.map(([year, v], i) => `${i ? 'L' : 'M'}${(x(year) + bw / 2).toFixed(1)} ${y(v).toFixed(1)}`).join(''), class: 'clim-ma' }));
    // OLS trend
    if (ols) {
        const y0 = ols.intercept + ols.slope * first - baseline.mean;
        const lastFull = usable[usable.length - 1].year;
        const y1 = ols.intercept + ols.slope * lastFull - baseline.mean;
        svg.appendChild(svgNode('line', { x1: x(first) + bw / 2, y1: y(y0), x2: x(lastFull) + bw / 2, y2: y(y1), class: 'clim-trend' }));
    }
    svg.appendChild(svgNode('text', { x: L, y: 10, class: 'clim-axis clim-unit' }, `Dị thường (${spec.unit}) so với ${baseline.label.startsWith('chuẩn') ? '1991–2020' : 'TB chuỗi'}`));
    svg.addEventListener('click', event => {
        const year = Number(event.target.closest('[data-year]')?.dataset.year);
        if (year) climateSyncMapYear(year);
    });
    svg.addEventListener('keydown', event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        const year = Number(event.target.closest('[data-year]')?.dataset.year);
        if (year) { event.preventDefault(); climateSyncMapYear(year); }
    });
    return svg;
}

function climateSyncMapYear(year) {
    const slider = document.getElementById('workspace-time-slider');
    if (!slider) return;
    const clamped = Math.max(Number(slider.min), Math.min(Number(slider.max), year));
    slider.value = String(clamped);
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    slider.dispatchEvent(new Event('change', { bubbles: true }));
    showToast(clamped === year
        ? `Thanh thời gian bản đồ đã chuyển về năm ${year}. Bật lớp NDVI/nhiệt bề mặt để xem cùng năm.`
        : `Năm ${year} nằm ngoài thanh thời gian (${slider.min}–${slider.max}); đã đặt ${clamped}.`);
}

function kpi(label, value, sub, tone = '') {
    const box = el('div', `climate-kpi${tone ? ` is-${tone}` : ''}`);
    box.append(el('span', 'climate-kpi-label', label), el('strong', 'climate-kpi-value', value));
    if (sub) box.appendChild(el('small', 'climate-kpi-sub', sub));
    return box;
}

function renderClimateResult() {
    const box = document.getElementById('climate-result');
    if (!box || !climateState.annual) return;
    const varKey = document.getElementById('climate-var').value;
    const periods = readClimatePeriods();
    const result = analyseClimate(climateState.annual, varKey, periods);
    box.replaceChildren();
    if (result.error) { box.appendChild(el('p', 'ui-empty', result.error)); return; }
    const { spec, ols, mk, baseline, compare, usable, constant } = result;
    const d = spec.digits;
    const unit = spec.unit;
    const first = usable[0].year;
    const last = usable[usable.length - 1].year;
    const loc = climateState.location;
    const json = climateState.data;
    const model = CLIMATE_MODELS[climateState.model];
    const cellKmNS = model.cellDeg * 111.32;
    const cellKmEW = model.cellDeg * 111.32 * Math.cos(json.latitude * Math.PI / 180);

    const head = el('div', 'climate-head');
    head.append(el('strong', '', `${spec.label} · ${loc.name}`), el('span', '', `${first}–${last} · ${usable.length} năm đủ số liệu · ${model.label}`));
    box.appendChild(head);
    box.appendChild(renderClimateStripes(result));
    box.appendChild(el('p', 'climate-stripes-caption', `Mỗi vạch là một năm; màu theo dị thường so với ${baseline.label} (thang ±2,5 độ lệch chuẩn).`));

    const kpis = el('div', 'climate-kpis');
    if (constant) {
        kpis.appendChild(kpi('Giá trị', `${fmtNum(result.values[0], d)} ${unit}`, 'không đổi qua các năm'));
    } else {
        const per10 = ols.slope * 10;
        const sig = ols.p < 0.05 && mk.p < 0.05;
        const rel = spec.relative && baseline.mean ? ` (${fmtSigned(per10 / baseline.mean * 100, 1)} %)` : '';
        kpis.append(
            kpi('Xu thế OLS', `${fmtSigned(per10, d)} ${unit}/10 năm`, `KTC 95 %: ${fmtSigned(ols.ciLow * 10, d)} … ${fmtSigned(ols.ciHigh * 10, d)}${rel}`, sig ? (per10 > 0 ? 'up' : 'down') : ''),
            kpi('Độ dốc Sen', `${fmtSigned(mk.sen * 10, d)} ${unit}/10 năm`, `Mann–Kendall Z = ${fmtNum(mk.z, 2)}, ${fmtP(mk.p)}`),
            kpi('Thay đổi theo xu thế', `${fmtSigned(ols.slope * (last - first), d)} ${unit}`, `${first} → ${last} (${last - first} năm)`),
            kpi('Chuẩn so sánh', `${fmtNum(baseline.mean, d)} ${unit}`, baseline.label)
        );
    }
    box.appendChild(kpis);
    box.appendChild(renderClimateChart(result));
    const legend = el('div', 'climate-chart-legend');
    legend.innerHTML = '<span><i class="lg-bar"></i>Dị thường năm</span><span><i class="lg-ma"></i>TB trượt 11 năm</span><span><i class="lg-trend"></i>Xu thế OLS</span><span><i class="lg-partial"></i>Năm chưa đủ số liệu</span>';
    box.appendChild(legend);

    // Period comparison table
    const table = el('table', 'climate-compare');
    const thead = el('thead');
    const hr = el('tr');
    ['Giai đoạn', 'Số năm', `Trung bình (${unit})`].forEach(text => hr.appendChild(el('th', '', text)));
    thead.appendChild(hr);
    table.appendChild(thead);
    const tbody = el('tbody');
    [['A', periods.a, result.pa], ['B', periods.b, result.pb]].forEach(([label, [from, to], values]) => {
        const tr = el('tr');
        const name = el('td');
        name.append(el('span', `period-tag is-${label.toLowerCase()}`, label), document.createTextNode(` ${from}–${to}`));
        tr.append(name, el('td', '', String(values.length)), el('td', '', values.length ? fmtNum(climStats.mean(values), d) : '—'));
        tbody.appendChild(tr);
    });
    const diffRow = el('tr', 'is-diff');
    const diffText = compare ? `${fmtSigned(compare.diff, d)}${spec.relative && compare.ma ? ` (${fmtSigned(compare.diff / compare.ma * 100, 1)} %)` : ''}` : '—';
    diffRow.append(el('td', '', 'Δ = B − A'), el('td', '', compare ? `${fmtP(compare.p)}` : '—'), el('td', '', diffText));
    tbody.appendChild(diffRow);
    table.appendChild(tbody);
    box.appendChild(table);

    // Conclusions: numbers only / rule-based screening / checks (design system §3)
    const computed = [];
    const screening = [];
    if (!constant) {
        computed.push(`${spec.label} thay đổi ${fmtSigned(ols.slope * 10, d)} ${unit} mỗi 10 năm theo hồi quy tuyến tính ${first}–${last} (KTC 95 % ${fmtSigned(ols.ciLow * 10, d)} đến ${fmtSigned(ols.ciHigh * 10, d)}; ${fmtP(ols.p)} sau hiệu chỉnh tự tương quan, r₁ = ${fmtNum(ols.r1, 2)}, n hiệu dụng = ${fmtNum(ols.nEff, 1)}/${usable.length}).`);
        computed.push(`Độ dốc Sen ${fmtSigned(mk.sen * 10, d)} ${unit}/10 năm; Mann–Kendall τ = ${fmtNum(mk.tau, 2)}, ${fmtP(mk.p)}.`);
        const olsSig = ols.p < 0.05;
        const mkSig = mk.p < 0.05;
        const dir = ols.slope > 0 ? 'tăng' : 'giảm';
        if (olsSig && mkSig) screening.push(`Xu thế ${dir} có ý nghĩa thống kê ở mức 5 % theo cả hai phép kiểm định.`);
        else if (olsSig || mkSig) screening.push(`Hai phép kiểm định cho kết luận khác nhau (OLS ${fmtP(ols.p)}, Mann–Kendall ${fmtP(mk.p)}): bằng chứng xu thế ${dir} chưa vững, nên xét thêm chuỗi dài hơn hoặc số liệu trạm.`);
        else screening.push(`Chưa phát hiện xu thế có ý nghĩa thống kê: dao động giữa các năm (độ lệch chuẩn ${fmtNum(result.sd, d)} ${unit}) lớn hơn tín hiệu xu thế trong ${usable.length} năm.`);
        if (ols.r1 > 0.3) screening.push(`Tự tương quan bậc 1 của phần dư khá cao (r₁ = ${fmtNum(ols.r1, 2)}), các năm liên tiếp không độc lập; p của Mann–Kendall (không hiệu chỉnh) có thể lạc quan hơn thực tế.`);
    }
    if (compare) {
        computed.push(`Trung bình giai đoạn B (${periods.b[0]}–${periods.b[1]}) ${compare.diff >= 0 ? 'cao' : 'thấp'} hơn giai đoạn A (${periods.a[0]}–${periods.a[1]}) ${fmtNum(Math.abs(compare.diff), d)} ${unit}; kiểm định Welch t = ${fmtNum(compare.t, 2)}, bậc tự do ${fmtNum(compare.df, 1)}, ${fmtP(compare.p)}.`);
        screening.push(compare.p < 0.05
            ? `Khác biệt giữa hai giai đoạn có ý nghĩa thống kê ở mức 5 %.`
            : `Khác biệt giữa hai giai đoạn chưa có ý nghĩa thống kê ở mức 5 %; chênh lệch nằm trong biên dao động tự nhiên.`);
    } else {
        screening.push('Mỗi giai đoạn so sánh cần ít nhất 5 năm đủ số liệu nằm trong khoảng năm đã tải.');
    }
    if (spec.agg === 'count' && result.values.every(value => value === 0)) {
        screening.push(`Ô lưới không có ngày nào đạt ngưỡng trong cả chuỗi. Giá trị ô lưới là trung bình không gian nên cực trị thấp hơn số đo tại trạm; dùng chỉ tiêu này để xem chiều hướng, không đếm tuyệt đối.`);
    }
    const checks = [
        `Số liệu là tái phân tích ${model.label} (${model.note}), đại diện cho ô lưới khoảng ${fmtNum(cellKmNS, 0)} × ${fmtNum(cellKmEW, 0)} km có tâm ${fmtNum(json.latitude, 3)}°N, ${fmtNum(json.longitude, 3)}°E, cao độ ô lưới ${fmtNum(json.elevation, 0)} m, không phải số đo tại trạm.`,
        spec.kind === 'wet'
            ? 'Mưa tái phân tích có sai số lớn với mưa đối lưu và mưa cực trị; không dùng làm số liệu thiết kế (lũ thiết kế, mưa tần suất P %). Đối chiếu với trạm KTTV trước khi kết luận.'
            : 'Ô lưới ven biển có một phần mặt biển nên Tmax và biên độ nhiệt thường bị làm dịu so với trạm trong đất liền.',
        result.excluded.length ? `Không đưa vào thống kê ${result.excluded.length} năm thiếu hơn 5 % số ngày: ${result.excluded.join(', ')}.` : 'Mọi năm trong chuỗi đều đủ ≥ 95 % số ngày.',
        'Xu thế tuyến tính mô tả thay đổi trung bình trong khoảng đã chọn, không dùng để ngoại suy cho tương lai; đổi năm bắt đầu có thể đổi kết quả.'
    ];
    box.append(
        conclusionBlock('Kết luận có số liệu', computed, 'is-computed'),
        conclusionBlock('Nhận định sàng lọc', screening, 'is-screening'),
        conclusionBlock('Cần kiểm tra', checks, 'is-checks')
    );
    const method = el('p', 'monitor-method');
    method.textContent = `Cách tính: chuỗi ngày ${model.label} từ Open-Meteo Historical API → giá trị năm (TB, tổng, lớn nhất hoặc số ngày vượt ngưỡng; năm cần ≥ 95 % số ngày, tổng/số ngày được quy đổi theo tỷ lệ ngày có số liệu). Dị thường = giá trị năm − ${baseline.label}. OLS: sai số chuẩn hiệu chỉnh theo n_eff = n(1 − r₁)/(1 + r₁) (Santer và cs., 2000). Mann–Kendall có hiệu chỉnh giá trị trùng; độ dốc Sen = trung vị độ dốc từng cặp năm. Hai giai đoạn: kiểm định Welch hai phía. Ngưỡng nắng nóng 35 °C và mưa to > 50 mm/24 h theo cách phân cấp của ngành KTTV Việt Nam.`;
    box.appendChild(method);
    bumpKeywords(spec.kind === 'wet' ? ['climate', 'rain'] : ['climate', 'heatwave'], 'tab Khí hậu', 3);
}

/* ---------- v5-8. Climate monitor: controls ---------- */
function setClimateLocation(lat, lng, name) {
    climateState.location = { lat, lng, name };
    const label = document.getElementById('climate-loc-label');
    if (label) label.textContent = `${name} · ${lat.toFixed(4)}°N, ${lng.toFixed(4)}°E`;
    document.querySelectorAll('#climate-presets button').forEach(button => button.classList.toggle('is-on', button.dataset.name === name));
}
window.climatePickAt = function(latlng) {
    mapToolState.climatePick = false;
    document.getElementById('map')?.classList.remove('is-picking');
    document.getElementById('climate-pick')?.classList.remove('is-on');
    setClimateLocation(latlng.lat, latlng.lng, 'Điểm chọn trên bản đồ');
    window.switchMainTab('climate');
    window.runClimateAnalysis();
};
window.startClimatePick = function() {
    if (mapToolState.climatePick) {
        mapToolState.climatePick = false;
        document.getElementById('map')?.classList.remove('is-picking');
        document.getElementById('climate-pick')?.classList.remove('is-on');
        return;
    }
    mapToolState.climatePick = true;
    document.getElementById('map')?.classList.add('is-picking');
    document.getElementById('climate-pick')?.classList.add('is-on');
    showToast('Bấm một điểm trên bản đồ để phân tích chuỗi khí hậu. Esc để hủy.');
};
window.climateUseMapCenter = function() {
    const center = map.getCenter();
    setClimateLocation(center.lat, center.lng, 'Tâm bản đồ');
};

function drawClimateCell(json) {
    if (climateState.layer) climateState.layer.remove();
    const half = CLIMATE_MODELS[climateState.model].cellDeg / 2;
    const loc = climateState.location;
    climateState.layer = L.layerGroup([
        L.rectangle([[json.latitude - half, json.longitude - half], [json.latitude + half, json.longitude + half]], { className: 'climate-cell', weight: 2, dashArray: '6 4', fillOpacity: 0.08, interactive: false }),
        L.circleMarker([loc.lat, loc.lng], { radius: 6, weight: 2, className: 'climate-point', fillOpacity: 1 })
            .bindTooltip(`${loc.name}<br>Ô lưới ${CLIMATE_MODELS[climateState.model].label} dùng để tính`, { direction: 'top' })
    ]).addTo(map);
    const bounds = L.latLngBounds([[json.latitude - half, json.longitude - half], [json.latitude + half, json.longitude + half]]);
    if (!map.getBounds().contains(bounds)) map.fitBounds(bounds.pad(3), { maxZoom: 10 });
}

window.runClimateAnalysis = async function() {
    const status = document.getElementById('climate-status');
    const button = document.getElementById('climate-run');
    const say = (text, kind = '') => { if (status) { status.textContent = text; status.dataset.kind = kind; } };
    if (!climateState.location) { say('Chọn một thành phố, tâm bản đồ hoặc bấm chọn trên bản đồ trước.', 'warn'); return; }
    const from = Number(document.getElementById('climate-from').value);
    const to = Number(document.getElementById('climate-to').value);
    const model = document.getElementById('climate-model').value;
    const minYear = model === 'era5_land' ? 1950 : 1940;
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < minYear || to > CLIMATE_NOW.getFullYear() || to - from < 9) {
        say(`Khoảng năm không hợp lệ: cần ${minYear} ≤ từ năm, đến năm ≤ ${CLIMATE_NOW.getFullYear()}, dài ít nhất 10 năm.`, 'warn');
        return;
    }
    if (climateState.running) return;
    climateState.running = true;
    if (button) button.disabled = true;
    say(`Đang tải chuỗi ngày ${CLIMATE_MODELS[model].label} ${from}–${to} (≈ ${((to - from + 1) * 365).toLocaleString('vi-VN')} ngày × 4 biến)…`, 'busy');
    try {
        const json = await fetchClimateDaily(climateState.location.lat, climateState.location.lng, from, to, model);
        climateState.data = json;
        climateState.model = model;
        climateState.annual = aggregateClimate(json);
        const valid = json.daily.temperature_2m_mean.filter(value => Number.isFinite(value)).length;
        if (!valid) throw new Error(model === 'era5_land' ? 'ô lưới ERA5-Land không có số liệu (điểm nằm trên biển); chọn ERA5' : 'ô lưới không có số liệu');
        drawClimateCell(json);
        renderClimateResult();
        document.getElementById('climate-export').disabled = false;
        say(`Đã tải ${json.daily.time.length.toLocaleString('vi-VN')} ngày. Đổi chỉ tiêu hoặc giai đoạn: kết quả tính lại ngay, không tải lại.`, 'ok');
    } catch (error) {
        say(`Không tải được số liệu khí hậu: ${error.message}. Kiểm tra mạng rồi bấm lại.`, 'error');
    } finally {
        climateState.running = false;
        if (button) button.disabled = false;
    }
};

window.exportClimateCsv = function() {
    if (!climateState.annual) return;
    const keys = Object.keys(CLIMATE_VARS);
    const header = ['year', ...keys.map(key => `${key}_${CLIMATE_VARS[key].unit === '°C' ? 'degC' : CLIMATE_VARS[key].unit === 'mm' ? 'mm' : 'days'}`), 'valid_days', 'complete'];
    const lines = [
        `# WebGIS Môi trường · ${CLIMATE_MODELS[climateState.model].label} qua Open-Meteo · ô lưới ${climateState.data.latitude}N ${climateState.data.longitude}E · cao độ ô ${climateState.data.elevation} m`,
        header.join(',')
    ];
    climateState.annual.forEach(row => {
        lines.push([row.year, ...keys.map(key => Number.isFinite(row.values[key]) ? row.values[key].toFixed(CLIMATE_VARS[key].digits + 1) : ''), row.valid.tmean, row.complete.tmean ? 1 : 0].join(','));
    });
    const name = climateState.location.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').replace(/\W+/g, '-').toLowerCase();
    downloadText(`khi-hau-${name}-${climateState.annual[0].year}-${climateState.annual[climateState.annual.length - 1].year}.csv`, lines.join('\n'), 'text/csv');
};

function applyClimatePreset(preset) {
    const last = CLIMATE_LAST_FULL_YEAR;
    const map5 = {
        p12: [[2000, 2009], [2010, 2019]],
        p23: [[2010, 2019], [2020, last]],
        p13: [[2000, 2009], [2020, last]],
        long: [[1981, 2000], [last - 19, last]]
    }[preset];
    if (!map5) return;
    [['climate-a-from', map5[0][0]], ['climate-a-to', map5[0][1]], ['climate-b-from', map5[1][0]], ['climate-b-to', map5[1][1]]]
        .forEach(([id, value]) => { const input = document.getElementById(id); if (input) input.value = value; });
    const fromInput = document.getElementById('climate-from');
    if (fromInput && Number(fromInput.value) > map5[0][0]) fromInput.value = map5[0][0];
    if (climateState.annual) renderClimateResult();
}

function initClimatePanel() {
    const presets = document.getElementById('climate-presets');
    if (presets) {
        CLIMATE_PLACES.forEach(([name, lat, lng]) => {
            const button = el('button', 'climate-chip', name);
            button.type = 'button';
            button.dataset.name = name;
            button.addEventListener('click', () => { setClimateLocation(lat, lng, name); window.runClimateAnalysis(); });
            presets.appendChild(button);
        });
    }
    const toInput = document.getElementById('climate-to');
    if (toInput) { toInput.max = String(CLIMATE_NOW.getFullYear()); toInput.value = String(CLIMATE_LAST_FULL_YEAR); }
    const p23 = document.querySelector('#climate-period-preset button[data-preset="p23"]');
    if (p23) p23.textContent = `2010–19 ↔ 2020–${String(CLIMATE_LAST_FULL_YEAR).slice(2)}`;
    const p13 = document.querySelector('#climate-period-preset button[data-preset="p13"]');
    if (p13) p13.textContent = `2000–09 ↔ 2020–${String(CLIMATE_LAST_FULL_YEAR).slice(2)}`;
    bindSegmented(document.getElementById('climate-period-preset'), button => applyClimatePreset(button.dataset.preset));
    applyClimatePreset('p13');
    document.getElementById('climate-var')?.addEventListener('change', renderClimateResult);
    ['climate-a-from', 'climate-a-to', 'climate-b-from', 'climate-b-to'].forEach(id => {
        document.getElementById(id)?.addEventListener('change', () => {
            document.querySelectorAll('#climate-period-preset button').forEach(button => { button.classList.remove('is-on'); button.setAttribute('aria-checked', 'false'); });
            if (climateState.annual) renderClimateResult();
        });
    });
}

/* ---------- v5-9. Wiring ---------- */
Object.assign(KW_LIB, {
    climate: ['Biến đổi khí hậu', 'climate change trend analysis'],
    heatwave: ['Nắng nóng cực đoan', 'extreme heat days trend']
});
if (!KW_LIB.rain) KW_LIB.rain = ['Lượng mưa', 'rainfall trend'];
TAB_META.climate = ['Biến đổi khí hậu', 'Chuỗi năm ERA5 · xu thế · so sánh hai giai đoạn'];
API_SOURCES.push(['ERA5 / ERA5-Land', 'ECMWF Copernicus C3S, qua Open-Meteo Historical API', 'Nhiệt độ, lượng mưa ngày 1940–nay cho tab Khí hậu', 'Trực tiếp, trễ ~5 ngày', 'https://open-meteo.com/en/docs/historical-weather-api']);

document.addEventListener('DOMContentLoaded', () => {
    buildReferenceLayers();
    addSovereigntyLabels();
    watchBasemapProviders();
    map.on('layeradd', event => hookLoadBar(event.layer));
    map.eachLayer(hookLoadBar);
    const roads = document.getElementById('ref-roads');
    const labels = document.getElementById('ref-labels');
    const opacity = document.getElementById('ref-opacity');
    if (roads) { roads.checked = referenceOverlay.roads; roads.addEventListener('change', () => { referenceOverlay.roads = roads.checked; storageSet('webgis-ref-roads', roads.checked); syncReferenceOverlay(); }); }
    if (labels) { labels.checked = referenceOverlay.labels; labels.addEventListener('change', () => { referenceOverlay.labels = labels.checked; storageSet('webgis-ref-labels', labels.checked); syncReferenceOverlay(); }); }
    if (opacity) { opacity.value = referenceOverlay.opacity; opacity.addEventListener('input', () => { referenceOverlay.opacity = Number(opacity.value); storageSet('webgis-ref-opacity', referenceOverlay.opacity); syncReferenceOverlay(); }); }
    document.getElementById('ref-mode')?.addEventListener('click', event => {
        const button = event.target.closest('button[data-mode]');
        if (button) window.setReferenceMode(button.dataset.mode);
    });
    initClimatePanel();
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && mapToolState.climatePick) window.startClimatePick();
    });
    syncReferenceOverlay();
    updateMapStatus();
});
