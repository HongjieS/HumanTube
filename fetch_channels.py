"""
YouTube Channel Fetcher
Expands the HumanTube whitelist by fetching top channels using YouTube Data API.
"""

import csv
import json
import os
import time
from urllib.request import urlopen, Request
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode

# Configuration
API_KEY = "AIzaSyDSc4r6RUsncUGa3J5DJ2miZpmYGJ56m38"
MIN_SUBSCRIBERS = 100_000  # Only include channels with 100K+ subscribers
MAX_RESULTS_PER_SEARCH = 50  # YouTube API max
OUTPUT_FILE = "youtube_whitelist_expanded.csv"
PROGRESS_FILE = "fetch_progress.json"
EXISTING_WHITELIST = "youtube_whitelist_500.txt"

# Search queries by category - designed to find established human creators
CATEGORY_SEARCHES = {
    "Education": [
        "educational videos", "science explained", "history documentary", 
        "math tutorial", "language learning", "university lecture",
        "how things work", "physics explained", "chemistry tutorial"
    ],
    "News": [
        "news channel", "journalism", "current events analysis",
        "investigative journalism", "world news", "political analysis"
    ],
    "Entertainment": [
        "comedy channel", "vlog channel", "reaction videos",
        "podcast show", "talk show", "sketch comedy", "late night show"
    ],
    "Music": [
        "music artist official", "band official channel", "singer songwriter",
        "music producer", "live performance", "music video official"
    ],
    "Gaming": [
        "gaming channel", "gameplay videos", "esports",
        "game reviews", "gaming commentary", "speedrun"
    ],
    "Sports": [
        "sports highlights", "sports analysis", "football channel",
        "basketball channel", "soccer highlights", "sports commentary"
    ],
    "Tech": [
        "tech review channel", "technology news", "gadget review",
        "programming tutorial", "coding channel", "software development"
    ],
    "Food": [
        "cooking channel", "recipe videos", "chef channel",
        "food review", "cooking tutorial", "baking channel"
    ],
    "Travel": [
        "travel vlog", "travel documentary", "adventure travel",
        "destination guide", "travel tips"
    ],
    "Fitness": [
        "workout channel", "fitness training", "yoga channel",
        "home workout", "gym tutorial", "health and fitness"
    ],
    "Science": [
        "science channel", "space exploration", "nature documentary",
        "engineering explained", "biology explained", "astronomy"
    ],
    "DIY": [
        "diy projects", "home improvement", "craft tutorial",
        "woodworking", "maker channel", "restoration"
    ],
    "Documentary": [
        "documentary channel", "true crime", "nature documentary",
        "historical documentary", "biography documentary"
    ],
    "Finance": [
        "personal finance", "investing channel", "stock market",
        "financial education", "money management", "economics explained"
    ],
    "Art": [
        "art tutorial", "drawing channel", "painting tutorial",
        "digital art", "animation channel", "artist channel"
    ],
    "Automotive": [
        "car review", "automotive channel", "car restoration",
        "motorcycle channel", "car modification"
    ],
    "Kids": [
        "kids educational", "nursery rhymes", "children songs",
        "kids learning", "animated stories"
    ],
    "Lifestyle": [
        "lifestyle vlog", "minimalism", "productivity tips",
        "self improvement", "motivation channel"
    ]
}


def load_existing_channels():
    """Load existing channel IDs to avoid duplicates."""
    existing_ids = set()
    if os.path.exists(EXISTING_WHITELIST):
        with open(EXISTING_WHITELIST, 'r', encoding='utf-8') as f:
            reader = csv.reader(f)
            next(reader, None)  # Skip header
            for row in reader:
                if len(row) >= 3:
                    existing_ids.add(row[2])  # Channel ID is 3rd column
    return existing_ids


def load_progress():
    """Load progress from previous run."""
    if os.path.exists(PROGRESS_FILE):
        with open(PROGRESS_FILE, 'r', encoding='utf-8') as f:
            return json.load(f)
    return {"completed_searches": [], "channels": {}}


def save_progress(progress):
    """Save progress to resume later."""
    with open(PROGRESS_FILE, 'w', encoding='utf-8') as f:
        json.dump(progress, f, indent=2)


def api_request(endpoint, params):
    """Make a YouTube Data API request."""
    params['key'] = API_KEY
    url = f"https://www.googleapis.com/youtube/v3/{endpoint}?{urlencode(params)}"
    
    try:
        req = Request(url, headers={'User-Agent': 'HumanTube Channel Fetcher'})
        with urlopen(req, timeout=30) as response:
            return json.loads(response.read().decode('utf-8'))
    except HTTPError as e:
        if e.code == 403:
            print(f"[ERROR] API quota exceeded or forbidden. Error: {e.read().decode()}")
            return None
        raise
    except URLError as e:
        print(f"[ERROR] Network error: {e}")
        return None


def search_channels(query, max_results=50):
    """Search for channels matching a query."""
    params = {
        'part': 'snippet',
        'q': query,
        'type': 'channel',
        'maxResults': max_results,
        'order': 'relevance'
    }
    
    result = api_request('search', params)
    if not result:
        return []
    
    channels = []
    for item in result.get('items', []):
        channels.append({
            'channel_id': item['snippet']['channelId'],
            'title': item['snippet']['title'],
        })
    return channels


def get_channel_details(channel_ids):
    """Get detailed info for a list of channel IDs."""
    if not channel_ids:
        return []
    
    # API allows up to 50 IDs per request
    params = {
        'part': 'snippet,statistics',
        'id': ','.join(channel_ids)
    }
    
    result = api_request('channels', params)
    if not result:
        return []
    
    channels = []
    for item in result.get('items', []):
        snippet = item['snippet']
        stats = item.get('statistics', {})
        
        # Get subscriber count (may be hidden)
        sub_count = stats.get('subscriberCount')
        if sub_count:
            sub_count = int(sub_count)
        else:
            sub_count = 0
        
        # Get custom URL/handle
        custom_url = snippet.get('customUrl', '')
        if custom_url and not custom_url.startswith('@'):
            custom_url = '@' + custom_url
        
        channels.append({
            'channel_id': item['id'],
            'title': snippet['title'],
            'handle': custom_url,
            'subscribers': sub_count,
            'url': f"https://youtube.com/{custom_url}" if custom_url else f"https://youtube.com/channel/{item['id']}"
        })
    
    return channels


def export_to_csv(channels, filename):
    """Export channels to CSV format matching the whitelist format."""
    with open(filename, 'w', newline='', encoding='utf-8') as f:
        writer = csv.writer(f)
        writer.writerow(['Channel Name', 'Channel Handle', 'Channel ID', 'Channel URL', 'Category'])
        
        for channel in channels:
            writer.writerow([
                channel['title'],
                channel['handle'],
                channel['channel_id'],
                channel['url'],
                channel.get('category', '')
            ])


def main():
    print("=" * 60)
    print("HumanTube YouTube Channel Fetcher")
    print("=" * 60)
    
    # Load existing channels to avoid duplicates
    existing_ids = load_existing_channels()
    print(f"[INFO] Loaded {len(existing_ids)} existing channel IDs")
    
    # Load progress from previous run
    progress = load_progress()
    all_channels = progress.get('channels', {})
    completed_searches = set(progress.get('completed_searches', []))
    
    print(f"[INFO] Resuming with {len(all_channels)} channels already fetched")
    print(f"[INFO] {len(completed_searches)} searches already completed")
    
    # Track API quota usage
    quota_used = 0
    QUOTA_LIMIT = 9500  # Leave some buffer
    
    try:
        for category, queries in CATEGORY_SEARCHES.items():
            print(f"\n[CATEGORY] {category}")
            
            for query in queries:
                search_key = f"{category}:{query}"
                
                if search_key in completed_searches:
                    print(f"  [SKIP] Already searched: {query}")
                    continue
                
                if quota_used >= QUOTA_LIMIT:
                    print(f"\n[WARNING] Approaching quota limit ({quota_used} units used)")
                    print("[INFO] Saving progress and stopping. Run again tomorrow to continue.")
                    break
                
                print(f"  [SEARCH] '{query}'...")
                
                # Search for channels (costs 100 quota units)
                channels = search_channels(query, MAX_RESULTS_PER_SEARCH)
                quota_used += 100
                
                if not channels:
                    print(f"    [WARN] No results or API error")
                    time.sleep(1)
                    continue
                
                # Filter out existing channels
                new_channel_ids = [
                    c['channel_id'] for c in channels 
                    if c['channel_id'] not in existing_ids and c['channel_id'] not in all_channels
                ]
                
                if not new_channel_ids:
                    print(f"    [INFO] All {len(channels)} channels already in list")
                    completed_searches.add(search_key)
                    continue
                
                # Get channel details (costs 1 quota unit per batch of 50)
                details = get_channel_details(new_channel_ids)
                quota_used += 1
                
                # Filter by subscriber count and add category
                for channel in details:
                    if channel['subscribers'] >= MIN_SUBSCRIBERS:
                        channel['category'] = category
                        all_channels[channel['channel_id']] = channel
                        existing_ids.add(channel['channel_id'])
                
                added_count = len([c for c in details if c['subscribers'] >= MIN_SUBSCRIBERS])
                print(f"    [OK] Added {added_count} channels (100K+ subs) from {len(details)} found")
                
                completed_searches.add(search_key)
                
                # Save progress periodically
                if len(completed_searches) % 5 == 0:
                    progress['completed_searches'] = list(completed_searches)
                    progress['channels'] = all_channels
                    save_progress(progress)
                
                # Rate limiting - be nice to the API
                time.sleep(0.5)
            
            if quota_used >= QUOTA_LIMIT:
                break
    
    except KeyboardInterrupt:
        print("\n[INFO] Interrupted by user. Saving progress...")
    
    except Exception as e:
        print(f"\n[ERROR] {e}")
        print("[INFO] Saving progress...")
    
    finally:
        # Always save progress
        progress['completed_searches'] = list(completed_searches)
        progress['channels'] = all_channels
        save_progress(progress)
        
        # Export all channels to CSV
        channel_list = sorted(all_channels.values(), key=lambda x: x['subscribers'], reverse=True)
        export_to_csv(channel_list, OUTPUT_FILE)
        
        print("\n" + "=" * 60)
        print(f"[DONE] Total channels collected: {len(all_channels)}")
        print(f"[DONE] Quota units used this run: {quota_used}")
        print(f"[DONE] Output saved to: {OUTPUT_FILE}")
        print(f"[DONE] Progress saved to: {PROGRESS_FILE}")
        print("=" * 60)
        
        if quota_used >= QUOTA_LIMIT:
            print("\n[TIP] Quota limit reached. Run this script again tomorrow to continue.")


if __name__ == "__main__":
    main()
