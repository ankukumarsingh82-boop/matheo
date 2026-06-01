"use strict";
/**
 * NCERT 7~12 개념학습 콘텐츠 — 학년별 파일 통합.
 */
var __assign = (this && this.__assign) || function () {
    __assign = Object.assign || function(t) {
        for (var s, i = 1, n = arguments.length; i < n; i++) {
            s = arguments[i];
            for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p))
                t[p] = s[p];
        }
        return t;
    };
    return __assign.apply(this, arguments);
};
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.CHAPTER_CONTENT = void 0;
var class_7_1 = require("./class-7");
var class_8_1 = require("./class-8");
var class_9_1 = require("./class-9");
var class_10_1 = require("./class-10");
var class_11_1 = require("./class-11");
var class_12_1 = require("./class-12");
__exportStar(require("./types"), exports);
exports.CHAPTER_CONTENT = __assign(__assign(__assign(__assign(__assign(__assign({}, class_7_1.CLASS_7_CONTENT), class_8_1.CLASS_8_CONTENT), class_9_1.CLASS_9_CONTENT), class_10_1.CLASS_10_CONTENT), class_11_1.CLASS_11_CONTENT), class_12_1.CLASS_12_CONTENT);
