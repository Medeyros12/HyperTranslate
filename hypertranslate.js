//Load dependencies
function init(){
  //insert this script into the page
  var imported = document.createElement('script');
  imported.src = 'utilities.js';
  document.head.appendChild(imported);
}

//sometimes stuff doesn't load correctly. Call this again if things seem off
init();

var supportedLangs = ["af","sq","am","ar","hy","az","eu","bn","bs","bg","ca","ceb","zh-CN","zh-TW","co","hr","cs","da","nl",
            "en","eo","et","fi","fr","fy","gl","ka","de","el","gu","ht","ha","haw","iw","hi","hmn","hu","is","id","ga",
            "ja","jw","kn","kk","km","ko","ku","lo","lv","lt","lb","mk","mg","ms","ml","mt","mi","mr","mn","ne","no","ny",
            "ps","fa","pl","pt","pa","ro","ru","sm","gd","sr","st","sn","sd","si","sk","sl","so","es","sw","sv",
            "tl","tg","ta","te","th","tr","uk","ur","uz","vi","cy","xh","yi","yo","zu"];


/**
The main engine, calls the Google Translate API to translate the text
-- Parameters --
  text (string): the original text to translate
  begin_lang (string): the language of the original text as an ISO language pair
                      (set to "auto" to have the Translate servers figure out the language)
  end_lang (string): the ISO pair of the language to output
  count (integer): the number of times to translate
  invalid_callback (function(string)): if there is a problem with the query this is called
  error_callback (function()): called if there is a porblem with the network request
  prog_callback (function(int,string)): called on progress updates, with the language used
  complete_callback (function(string)): called when the translation completes, returns the result


*/

function hypertranslate(text, begin_lang, end_lang, count,invalid_callback,error_callback,prog_callback,complete_callback,path){
 if (!isSupportedLang(begin_lang)){
    invalid_callback("\""+begin_lang + "\" is not a supported starting language.");
    prog_callback(100,"");
    return;
  }
  /*if (!isSupportedLang(end_lang)){
    invalid_callback("\""+end_lang + "\" is not a supported ending language.");
    prog_callback(100,"");
    return;
  }*/

  //make sure count is a number
  if (isNaN(count)){
    prog_callback(100,"");
    invalid_callback("The Translate # Times field has an invalid number.");
    return;
  }
  if (count.length == 0){
    prog_callback(100,"");
    invalid_callback("The Translate # Times field has an invalid number.");
    return;
  }

  var progress = 0;

  translate(text,begin_lang,end_lang,
    function callback(string,sourceLang,targetLang){
      //set up variables
      progress++;
      //parse the returned data into JSON
      var formatted = JSON.parse(string);
      var realText = "";

      for (var line = 0; line < formatted[0].length; ++line) {
        realText += formatted[0][line][0];
      }

      //call finished if done
      if (progress >= count){
        translate(realText,targetLang,end_lang,function(str,src,tgt,prog_callback,complete_callback){
          var f = JSON.parse(str);
          var r = "";
          for (var line = 0; line < f[0].length; ++line) {
            r += f[0][line][0];
          }
          prog_callback(100,end_lang);
          complete_callback(r);
        },error_callback,prog_callback,complete_callback)
      }

      //otherwise do it again
      else{
        var lang = (path && path[progress-1]) ? path[progress-1] : supportedLangs[getRandom(0,supportedLangs.length)];
        prog_callback(progress/count*100,lang);
        translate(realText,targetLang,lang,callback,error_callback);
      }
    });

}

//helper method for the translate recursive loop
function translate(text, sourceLang, targetLang,callback,error_callback,prog_callback,complete_callback){
 var url = "https://translate.googleapis.com/translate_a/single?client=gtx&sl="
            + sourceLang + "&tl=" + targetLang + "&dt=t&q=" + encodeURIComponent(text);
  httpGetAsync(url,function(string){
    callback(string,sourceLang,targetLang,prog_callback,complete_callback);
  },error_callback);
}

/**
 Determines if the ISO code is a supported language
 -- Parameters --
    str (string): the string to test
-- Returns --
    true if the string is a supported ISO code, false if not
*/
function isSupportedLang(str){
  return arrayContains(supportedLangs,str) || str == "auto";
}


/* ------------------------------------------------------------------
   TXT / long text support
------------------------------------------------------------------ */

//max characters per request (the GET URL has a size limit, and non-latin text grows when URL-encoded)
var MAX_CHUNK = 800;

/**
Splits text into pieces of at most `max` characters, preferring line and sentence breaks.
Joining the pieces ("".join) gives back exactly the original text.
*/
function splitIntoChunks(text, max){
  var chunks = [];
  var current = "";
  var lines = text.match(/[^\n]*\n|[^\n]+$/g) || [];

  function push(piece){
    if (current.length + piece.length > max && current.length > 0){
      chunks.push(current);
      current = "";
    }
    current += piece;
  }

  for (var i = 0; i < lines.length; i++){
    var line = lines[i];
    if (line.length <= max){
      push(line);
      continue;
    }
    //very long line: break into sentences, and hard-cut anything still too long
    var sentences = line.match(/[^.!?。！？]+[.!?。！？]*\s*|[.!?。！？]+\s*/g) || [line];
    for (var j = 0; j < sentences.length; j++){
      var s = sentences[j];
      while (s.length > max){
        push(s.substring(0, max));
        s = s.substring(max);
      }
      push(s);
    }
  }
  if (current.length > 0){ chunks.push(current); }
  return chunks;
}

/**
Same as hypertranslate, but accepts text of any length (e.g. the contents of a TXT file).
The text is split into chunks, which are translated one after another using the same
chain of languages. Progress is reported for the whole text (0-100).
The language passed to prog_callback is only non-empty when it is part of the chain.
*/
function hypertranslateChunked(text, begin_lang, end_lang, count, invalid_callback, error_callback, prog_callback, complete_callback){
  if (!isSupportedLang(begin_lang)){
    prog_callback(100,"");
    invalid_callback("\""+begin_lang + "\" is not a supported starting language.");
    return;
  }
  if (isNaN(count) || String(count).length == 0 || parseInt(count) < 1){
    prog_callback(100,"");
    invalid_callback("The Translate # Times field has an invalid number.");
    return;
  }
  count = parseInt(count);

  var chunks = splitIntoChunks(text, MAX_CHUNK);
  if (chunks.length == 0){
    prog_callback(100,"");
    complete_callback("");
    return;
  }

  //choose the language chain once so every chunk takes the same path
  var path = [];
  for (var i = 0; i < count - 1; i++){
    path.push(supportedLangs[getRandom(0, supportedLangs.length)]);
  }

  var results = [];
  var index = 0;

  function next(){
    if (index >= chunks.length){
      prog_callback(100,"");
      complete_callback(results.join(""));
      return;
    }
    var current = index;
    var m = chunks[current].match(/^(\s*)([\s\S]*?)(\s*)$/);
    if (m[2] === ""){ //only whitespace, keep as is
      results.push(chunks[current]);
      index++;
      next();
      return;
    }
    hypertranslate(m[2], begin_lang, end_lang, count, invalid_callback, error_callback,
      function(p, lang){
        var overall = (current + p / 100) / chunks.length * 100;
        prog_callback(Math.min(overall, 99.9), current == 0 ? lang : "");
      },
      function(translated){
        results.push(m[1] + translated + m[3]);
        index++;
        next();
      }, path);
  }
  next();
}
